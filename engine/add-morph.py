#!/usr/bin/env python3
"""Inject native PowerPoint Morph in the presentation's actual slide order."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import sys
from zipfile import ZipFile
from xml.dom import Node, minidom

from ppt_package import P, Package, parse_xml, same_file, tag, temporary_output, xml_bytes

MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
P159 = "http://schemas.microsoft.com/office/powerpoint/2015/09/main"
AC = tag(MC, "AlternateContent")
TRANSITION = tag(P, "transition")
TIMING_OR_EXT = {tag(P, "timing"), tag(P, "extLst")}
CLRMAP = tag(P, "clrMapOvr")
BEFORE_TRANSITION = {tag(P, "cSld"), CLRMAP}
BRANCH = {tag(MC, "Choice"), tag(MC, "Fallback")}
XMLNS = "http://www.w3.org/2000/xmlns/"
EFFECT_NAMESPACES = {P, P14, P159, "http://schemas.microsoft.com/office/powerpoint/2012/main"}
PRESERVED = {tag(P, "sndAc"), tag(P, "extLst")}


def parse_slide_selection(spec: str, total: int) -> set[int]:
    if not spec:
        return set(range(2, total + 1))
    selected = set()
    for token in spec.split(","):
        match = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", token.strip())
        if not match:
            raise ValueError(f"Invalid slide selector: {token!r}")
        start, end = int(match[1]), int(match[2] or match[1])
        if not 1 <= start <= end <= total:
            raise ValueError(f"Slide selector {token!r} is out of bounds (1..{total})")
        selected.update(range(start, end + 1))
    return selected


def children(node):
    return [child for child in node.childNodes if child.nodeType == Node.ELEMENT_NODE]


def qualified(node) -> str:
    return tag(node.namespaceURI, node.localName)


def branches(alternate):
    return [child for child in children(alternate) if qualified(child) in BRANCH]


def slide_tags(node):
    if qualified(node) == AC:
        return {name for branch in branches(node) for child in children(branch) for name in slide_tags(child)}
    return {qualified(node)}


def namespace_aliases(root):
    prefixes = {}
    for node in [root, *root.getElementsByTagName("*")]:
        for attribute in node.attributes.values():
            if attribute.namespaceURI == XMLNS:
                prefixes.setdefault(attribute.localName, set()).add(attribute.value)
    aliases = {}
    for uri, preferred in ((MC, "mc"), (P, "p"), (P14, "p14"), (P159, "p159")):
        bound = next((name for name, values in prefixes.items()
                      if values == {uri} and root.getAttributeNS(XMLNS, name) == uri
                      and name != "xmlns"), None)
        if bound is None:
            bound = preferred
            index = 1
            while bound in prefixes:
                bound = f"{preferred}m{index}"
                index += 1
            root.setAttributeNS(XMLNS, f"xmlns:{bound}", uri)
            prefixes[bound] = {uri}
        aliases[uri] = bound
    return aliases


class MorphEdit:
    def __init__(self, document, option, duration):
        self.document = document
        self.aliases = namespace_aliases(document.documentElement)
        self.option = option
        self.duration = str(duration)
        self.speed = "fast" if duration <= 500 else "slow" if duration >= 1500 else "med"

    def element(self, uri, name):
        return self.document.createElementNS(uri, f"{self.aliases[uri]}:{name}")

    def strip_effects(self, scope):
        for node in children(scope):
            if qualified(node) == AC:
                for branch in branches(node):
                    self.strip_effects(branch)
                if all(not children(branch) for branch in branches(node)):
                    scope.removeChild(node)
            elif node.namespaceURI in EFFECT_NAMESPACES and qualified(node) not in PRESERVED:
                scope.removeChild(node)

    def update_transition(self, transition, modern):
        self.strip_effects(transition)
        transition.setAttribute("spd", self.speed)
        if transition.hasAttributeNS(P14, "dur"):
            transition.removeAttributeNS(P14, "dur")
        if modern:
            transition.setAttributeNS(P14, f"{self.aliases[P14]}:dur", self.duration)
        effect = self.element(P159, "morph") if modern else self.element(P, "fade")
        if modern:
            effect.setAttribute("option", self.option)
        transition.insertBefore(effect, transition.firstChild) if transition.firstChild else transition.appendChild(effect)

    def alternate(self, previous=None):
        alternate = self.element(MC, "AlternateContent")
        for name, modern in (("Choice", True), ("Fallback", False)):
            branch = self.element(MC, name)
            if modern:
                branch.setAttribute("Requires", self.aliases[P159])
            alternate.appendChild(branch)
            # DOM cloning keeps local xmlns declarations and QName-valued MC attributes.
            transition = previous.cloneNode(True) if previous is not None else self.element(P, "transition")
            branch.appendChild(transition)
            self.update_transition(transition, modern)
        return alternate

    def refresh_existing(self, node):
        items = branches(node)
        if len(items) != 2 or qualified(items[0]) != tag(MC, "Choice") or qualified(items[1]) != tag(MC, "Fallback"):
            return False
        if any([qualified(child) for child in children(branch)] != [TRANSITION] for branch in items):
            return False
        choice = items[0]
        token = choice.getAttribute("Requires").split()
        if len(token) != 1:
            return False
        scope = choice
        while scope.nodeType == Node.ELEMENT_NODE and not scope.hasAttributeNS(XMLNS, token[0]):
            scope = scope.parentNode
        if scope.nodeType != Node.ELEMENT_NODE or scope.getAttributeNS(XMLNS, token[0]) != P159:
            return False
        modern, legacy = (children(branch)[0] for branch in items)
        if not any(qualified(child) == tag(P159, "morph") for child in children(modern)):
            return False
        self.update_transition(modern, True)
        self.update_transition(legacy, False)
        return True

    def insert(self, scope):
        items = children(scope)
        tag_sets = [slide_tags(node) for node in items]
        transition_indices = [index for index, kinds in enumerate(tag_sets) if TRANSITION in kinds]
        if len(transition_indices) > 1:
            raise ValueError("Slide contains multiple p:transition elements or mc:AlternateContent transition blocks")
        if transition_indices:
            first_transition = transition_indices[0]
            if any(tag_sets[index] & TIMING_OR_EXT for index in range(first_transition)):
                raise ValueError(
                    "Slide mixes p:timing/p:extLst before p:transition across sibling or mc:AlternateContent blocks"
                )
        for index, kinds in enumerate(tag_sets):
            if kinds & BEFORE_TRANSITION and any(tag_sets[prev] & (TIMING_OR_EXT | {TRANSITION}) for prev in range(index)):
                raise ValueError(
                    "Slide mixes p:cSld/p:clrMapOvr after p:transition/p:timing/p:extLst across sibling or mc:AlternateContent blocks"
                )
        for node, kinds in zip(items, tag_sets):
            kind = qualified(node)
            if kind == TRANSITION:
                scope.replaceChild(self.alternate(node), node)
                return
            if kind == AC and (TRANSITION in kinds or (kinds & BEFORE_TRANSITION and kinds & TIMING_OR_EXT)):
                if not self.refresh_existing(node):
                    for branch in branches(node):
                        self.insert(branch)
                return
            if kinds & TIMING_OR_EXT:
                scope.insertBefore(self.alternate(), node)
                return
        scope.appendChild(self.alternate())


def slide_shape_cnvprs(root):
    """Yield <p:cNvPr> elements for top-level shapes inside <p:cSld>/<p:spTree>."""
    shape_tags = {tag(P, n) for n in ("sp", "pic", "grpSp", "cxnSp", "graphicFrame")}
    nv_tags = {tag(P, n) for n in ("nvSpPr", "nvPicPr", "nvGrpSpPr", "nvCxnSpPr", "nvGraphicFramePr")}
    cnvpr_tag = tag(P, "cNvPr")
    for csld in children(root):
        if qualified(csld) != tag(P, "cSld"):
            continue
        for tree in children(csld):
            if qualified(tree) != tag(P, "spTree"):
                continue
            for shape in children(tree):
                if qualified(shape) not in shape_tags:
                    continue
                for nv in children(shape):
                    if qualified(nv) not in nv_tags:
                        continue
                    for cnv in children(nv):
                        if qualified(cnv) == cnvpr_tag:
                            yield cnv
                            break
                    break


def slide_morph_anchors(data: bytes) -> set[str]:
    document = minidom.parseString(data)
    anchors = set()
    for cnv in slide_shape_cnvprs(document.documentElement):
        name = cnv.getAttribute("name")
        if name.startswith("!!"):
            anchors.add(name)
    return anchors


def _dedupe_cnvprs(root, slide_number: int) -> bool:
    prefix = f"s{slide_number:02d}__"
    cnvprs = list(slide_shape_cnvprs(root))
    occupied = {
        cnv.getAttribute("name")
        for cnv in cnvprs
        if cnv.getAttribute("name").startswith("!!") or cnv.getAttribute("name").startswith(prefix)
    }
    changed = False
    for index, cnv in enumerate(cnvprs):
        name = cnv.getAttribute("name") or f"shape_{index}"
        if name.startswith("!!") or name.startswith(prefix):
            continue
        candidate = f"{prefix}{index}_{name}"
        suffix = 1
        while candidate in occupied:
            candidate = f"{prefix}{index}_{suffix}_{name}"
            suffix += 1
        cnv.setAttribute("name", candidate)
        occupied.add(candidate)
        changed = True
    return changed


def dedupe_slide_shape_names_xml(data: bytes, slide_number: int) -> bytes:
    parse_xml(data)
    document = minidom.parseString(data)
    changed = _dedupe_cnvprs(document.documentElement, slide_number)
    return document.toxml(encoding="UTF-8", standalone=True) if changed else data


def inject_morph_into_slide_xml(data: bytes, option: str, duration: int,
                                *, dedupe_slide_number: int | None = None) -> bytes:
    parse_xml(data)
    document = minidom.parseString(data)
    root = document.documentElement
    if dedupe_slide_number is not None:
        _dedupe_cnvprs(root, dedupe_slide_number)
    edit = MorphEdit(document, option, duration)
    edit.insert(root)
    return document.toxml(encoding="UTF-8", standalone=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    output = parser.add_mutually_exclusive_group()
    output.add_argument("-o", "--out", type=Path, help="Output (default: <stem>-morph.pptx)")
    output.add_argument("--in-place", action="store_true", help="Atomically replace the input .pptx")
    parser.add_argument("--option", choices=["byObject", "byWord", "byChar"], default="byObject")
    parser.add_argument("--duration", type=int, default=800, help="Transition duration, 100..10000 ms")
    parser.add_argument("--slides", default="", help="Slide positions, e.g. 2-10 or 2,4,6 (default: 2..end)")
    parser.add_argument("--anchored-only", action="store_true",
                        help="Only inject Morph on slides sharing at least one !! anchor name with the previous slide")
    parser.add_argument("--dedupe-names", action="store_true",
                        help="Prefix non-!! top-level shape names with slide numbers to prevent unintended cross-slide matches")
    args = parser.parse_args()
    source = args.input
    target = source if args.in_place else args.out or source.with_name(source.stem + "-morph.pptx")
    staged = None
    try:
        if source.suffix.lower() != ".pptx" or target.suffix.lower() != ".pptx":
            raise ValueError("Morph edits standard .pptx presentations only. Use template:clone to create a .pptx from a .potx.")
        if not args.in_place and same_file(source, target):
            raise ValueError("Overwriting the source requires --in-place")
        if not 100 <= args.duration <= 10000:
            raise ValueError("--duration must be in 100..10000 ms")
        with ZipFile(source) as archive:
            package = Package(archive, source.suffix, unsigned=True)
            if not package.slides:
                raise ValueError("The presentation has no slides")
            selected = parse_slide_selection(args.slides, len(package.slides))
            if args.anchored_only:
                anchors = {number: slide_morph_anchors(package.read(slide.part))
                           for number, slide in enumerate(package.slides, 1)}
                selected = {number for number in selected if number > 1 and (anchors[number] & anchors[number - 1])}
            dedupe_targets = (selected | {n - 1 for n in selected if n > 1}) if args.dedupe_names else set()
            changes = {}
            for number, slide in enumerate(package.slides, 1):
                if number in selected:
                    changes[package.names[slide.part]] = inject_morph_into_slide_xml(
                        package.read(slide.part),
                        args.option,
                        args.duration,
                        dedupe_slide_number=number if number in dedupe_targets else None,
                    )
                elif number in dedupe_targets:
                    raw = package.read(slide.part)
                    updated = dedupe_slide_shape_names_xml(raw, number)
                    if updated != raw:
                        changes[package.names[slide.part]] = updated
            staged = temporary_output(target)
            package.write(staged, changes)
        os.replace(staged, target)
        print(f"[OK] Morph ({args.option}, {args.duration}ms) on {len(selected)} slide(s) -> {target}")
        if args.anchored_only and not selected:
            print("[WARN] 0 adjacent slides share a !! anchor name; no Morph transitions were added. "
                  "Assign matching !! shape names across consecutive slides or omit --anchored-only.")
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
