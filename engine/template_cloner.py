"""Clone selected template slides inside their original Open Packaging Convention package."""
from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from copy import deepcopy
import os
from pathlib import Path
import posixpath
import re
from urllib.parse import parse_qs, quote, urlsplit
from uuid import uuid4
from zipfile import ZipFile

from lxml import etree

if __package__:
    from .ppt_package import (
        CT, NOTES_SLIDE, P, R, TYPES, Package, parse_xml, rel_part, same_file, tag, temporary_output, xml_bytes,
    )
else:
    from ppt_package import (
        CT, NOTES_SLIDE, P, R, TYPES, Package, parse_xml, rel_part, same_file, tag, temporary_output, xml_bytes,
    )

A = "http://schemas.openxmlformats.org/drawingml/2006/main"
P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
APP = "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"
SHARED = {"slideLayout", "slideMaster", "notesMaster", "theme", "image", "audio", "video", "media", "slide"}


def select_pages(spec: str | Sequence[int], total: int) -> list[int]:
    if isinstance(spec, str):
        if not re.fullmatch(r"\s*\d+(?:\s*,\s*\d+)*\s*", spec):
            raise ValueError("--pages must list comma-separated page numbers")
        pages = [int(token) for token in spec.split(",")]
    else:
        pages = list(spec)
        if not pages or any(not isinstance(page, int) or isinstance(page, bool) for page in pages):
            raise ValueError("pages must be a non-empty sequence of integers")
    if any(not 1 <= number <= total for number in pages):
        raise ValueError(f"--pages contains a number outside 1..{total}")
    return pages


def target_uri(owner: str, part: str, original: str = "") -> str:
    fragment = urlsplit(original).fragment
    relative = posixpath.relpath(part, posixpath.dirname(owner) or ".")
    return quote(relative, safe="/!$&'()*+,;=:@") + ("#" + fragment if fragment else "")


class DuplicateParts:
    def __init__(self, package: Package, changes: dict[str, bytes]):
        self.package = package
        self.changes = changes
        self.occupied = set(package.case_names)
        self.additions = {}
        self.counters = {}

    def read(self, part: str) -> bytes:
        name = self.package.names[part]
        return self.changes[name] if name in self.changes else self.package.read(part)

    def allocate(self, part: str) -> str:
        stem, extension = posixpath.splitext(part)
        prefix = re.sub(r"\d+$", "", stem)
        if prefix == stem:
            prefix += "-"
        number = self.counters.get(prefix, 1)
        while True:
            candidate = f"{prefix}{number}{extension}"
            number += 1
            if candidate.casefold() not in self.occupied and rel_part(candidate).casefold() not in self.occupied:
                self.occupied.update({candidate.casefold(), rel_part(candidate).casefold()})
                self.counters[prefix] = number
                return candidate

    def duplicate(self, source: str, copied: dict[str, str]) -> str:
        if source in copied:
            return copied[source]
        part = copied[source] = self.allocate(source)
        archive_name = quote(part, safe="/!$&'()*+,;=:@")
        self.additions[archive_name] = self.read(source)
        etree.SubElement(self.package.types, tag(CT, "Override"), PartName="/" + archive_name,
                         ContentType=self.package.content_type(source))
        source_rels = self.package.relationships.get(source)
        if source_rels:
            root = parse_xml(self.read(self.package.part(rel_part(source))))
            for relation in root:
                if not isinstance(relation.tag, str):
                    continue
                old, target = source_rels[relation.get("Id")]
                if target is None:
                    continue
                kind = old.get("Type").rsplit("/", 1)[-1]
                if target in copied:
                    target = copied[target]
                elif kind not in SHARED:
                    target = self.duplicate(target, copied)
                relation.set("Target", target_uri(part, target, old.get("Target")))
            self.additions[rel_part(archive_name)] = xml_bytes(root)
        return part


def fill_placeholders(data: bytes, values: dict[int, str]) -> bytes:
    root = parse_xml(data)
    placeholders = {}
    for shape in root.iter(tag(P, "sp")):
        ph = shape.find(f"{tag(P, 'nvSpPr')}/{tag(P, 'nvPr')}/{tag(P, 'ph')}")
        body = shape.find(tag(P, "txBody"))
        if ph is not None and body is not None:
            placeholders.setdefault(int(ph.get("idx", "0")), []).append(body)
    for idx, text in values.items():
        bodies = placeholders.get(idx, [])
        if len(bodies) != 1:
            raise ValueError(f"Expected one editable text placeholder with idx={idx}, found {len(bodies)}")
        body = bodies[0]
        paragraphs = body.findall(tag(A, "p"))
        first = deepcopy(paragraphs[0]) if paragraphs else etree.Element(tag(A, "p"))
        run = first.find(tag(A, "r"))
        style = run.find(tag(A, "rPr")) if run is not None else None
        for child in list(first):
            if child.tag in {tag(A, "r"), tag(A, "br"), tag(A, "fld")}:
                first.remove(child)
        for paragraph in paragraphs:
            body.remove(paragraph)
        for line in text.split("\n"):
            paragraph = deepcopy(first)
            run = etree.Element(tag(A, "r"))
            if style is not None:
                run.append(deepcopy(style))
            etree.SubElement(run, tag(A, "t")).text = line
            end = paragraph.find(tag(A, "endParaRPr"))
            paragraph.insert(paragraph.index(end) if end is not None else len(paragraph), run)
            body.append(paragraph)
    return xml_bytes(root)


def update_sections(root, ordered_ids: list[tuple[int, int]]) -> None:
    for section_list in root.iter(tag(P14, "sectionLst")):
        by_id = {}
        for section in section_list.findall(tag(P14, "section")):
            for node in section.findall(f"{tag(P14, 'sldIdLst')}/{tag(P14, 'sldId')}"):
                by_id[int(node.get("id"))] = section
            section_list.remove(section)
        last = None
        used = set()
        for old_id, slide_id in ordered_ids:
            source = by_id.get(old_id)
            if source is None:
                # Incomplete section data cannot be reconciled with the new slide order.
                extension = section_list.getparent()
                extension.getparent().remove(extension)
                break
            if source is not last:
                section = deepcopy(source)
                if source in used:
                    section.set("id", "{" + str(uuid4()).upper() + "}")
                used.add(source)
                section_list.append(section)
                ids = section.find(tag(P14, "sldIdLst"))
                ids.clear()
                last = source
            etree.SubElement(ids, tag(P14, "sldId"), id=str(slide_id))


def reachable(parts, graph):
    pending = list(parts)
    reached = set()
    while pending:
        part = pending.pop()
        if part not in reached:
            reached.add(part)
            pending.extend(graph.get(part, ()))
    return reached


def omit_unselected_parts(package: Package, removed: set[str], changes: dict[str, bytes]) -> tuple[set[str], set[str]]:
    """Cut links to excluded slides and notes, then discard their unused dependencies."""
    graph = {owner: [part for _, part in relationships.values() if part is not None]
             for owner, relationships in package.relationships.items()}
    main_relations = package.relationships[package.main]
    excluded = {main_relations[rid][1] for rid in removed}
    excluded.update(target for slide in list(excluded)
                    for rel, target in package.relationships.get(slide, {}).values()
                    if target is not None and rel.get("Type") == R + "/notesSlide")
    # Also identify orphan notesSlides via reverse notesSlide -> slide relationships
    # (handles unselected slides whose own .rels was corrupted).
    for owner, relationships in package.relationships.items():
        if not owner or package.content_type(owner) != NOTES_SLIDE:
            continue
        linked_slides = [
            target for rel, target in relationships.values()
            if target is not None and rel.get("Type") == R + "/slide"
        ]
        if linked_slides and all(target in excluded for target in linked_slides):
            excluded.add(owner)
    removed_main = set(removed)
    discarded = reachable(excluded, graph)
    for owner, relationships in package.relationships.items():
        unwanted = {rid for rid, (_, target) in relationships.items() if target in excluded}
        if not unwanted:
            continue
        graph[owner] = [part for part in graph[owner] if part not in excluded]
        if owner in excluded:
            continue
        if owner == package.main:
            removed_main.update(unwanted)
            continue
        rel_name = package.part(rel_part(owner))
        rels = package.xml(rel_name)
        for node in list(rels):
            if node.get("Id") in unwanted:
                rels.remove(node)
        changes[package.names[rel_name]] = xml_bytes(rels)
        if owner and (owner.endswith(".xml") or package.content_type(owner).endswith(("+xml", "/xml"))):
            root = package.xml(owner)
            for node in list(root.iter()):
                refs = [key for key, rid in node.attrib.items()
                        if key.startswith("{" + R + "}") and rid in unwanted]
                if not refs:
                    continue
                if node.tag in {tag(A, "hlinkClick"), tag(A, "hlinkMouseOver"), tag(A, "hlinkHover")}:
                    parent = node.getparent()
                    if parent is not None:
                        parent.remove(node)
                else:
                    for key in refs:
                        del node.attrib[key]
            changes[package.names[owner]] = xml_bytes(root)
    retained = reachable({""} | (package.names.keys() - discarded), graph)
    archive_names = set()
    for part in discarded - retained:
        for name in (part, rel_part(part)):
            canonical = package.case_names.get(name.casefold())
            if canonical is not None:
                archive_names.add(package.names[canonical])
                override = package.overrides.get(canonical.casefold())
                if override is not None:
                    package.types.remove(override)
    return archive_names, removed_main


def clone(package: Package, pages: list[int], fills: dict[int, dict[int, str]]):
    changes = {}
    selected_pages = set(pages)
    removed = {slide.rid for index, slide in enumerate(package.slides, 1) if index not in selected_pages}
    omitted, removed_main = omit_unselected_parts(package, removed, changes)
    duplicates = DuplicateParts(package, changes.copy())
    presentation = package.presentation
    main = package.main
    relationships = package.xml(package.part(rel_part(main)))
    by_rid = {node.get("Id"): node for node in relationships if isinstance(node.tag, str)}
    selected = set()
    ordered_ids = []
    page_ids = package.slide_list
    for node in list(page_ids):
        page_ids.remove(node)
    used_ids = {slide.id for slide in package.slides}
    next_id = max(used_ids, default=255) + 1
    next_rid = 1
    for number, page in enumerate(pages, 1):
        source = package.slides[page - 1]
        part, rid, slide_id = source.part, source.rid, source.id
        if page in selected:
            part = duplicates.duplicate(source.part, {})
            while f"rId{next_rid}" in by_rid:
                next_rid += 1
            rid = f"rId{next_rid}"
            relation = deepcopy(by_rid[source.rid])
            relation.set("Id", rid)
            relation.set("Target", target_uri(main, part))
            relationships.append(relation)
            by_rid[rid] = relation
            if next_id >= 2**31:
                next_id = 256
            while next_id in used_ids:
                next_id += 1
            slide_id = next_id
            used_ids.add(slide_id)
            next_id += 1
        selected.add(page)
        ordered_ids.append((source.id, slide_id))
        etree.SubElement(page_ids, tag(P, "sldId"), id=str(slide_id), attrib={tag(R, "id"): rid})
        if number in fills:
            if part == source.part:
                changes[package.names[part]] = fill_placeholders(duplicates.read(part), fills[number])
            else:
                name = quote(part, safe="/!$&'()*+,;=:@")
                duplicates.additions[name] = fill_placeholders(duplicates.additions[name], fills[number])

    for rid in removed_main:
        relationships.remove(by_rid[rid])
    removed_shows = set()
    for show in list(presentation.iter(tag(P, "custShow"))):
        slist = show.find(tag(P, "sldLst"))
        if slist is not None:
            for node in list(slist):
                if node.get(tag(R, "id")) in removed_main:
                    slist.remove(node)
            if not len(slist):
                if show.get("id") is not None:
                    removed_shows.add(show.get("id"))
                parent = show.getparent()
                if parent is not None:
                    parent.remove(show)
    for show_list in list(presentation.findall(tag(P, "custShowLst"))):
        if not len(show_list):
            parent = show_list.getparent()
            if parent is not None:
                parent.remove(show_list)
    for node in list(presentation.iter()):
        refs = [key for key, rid in node.attrib.items()
                if key.startswith("{" + R + "}") and rid in removed_main]
        if not refs:
            continue
        if node.tag in {tag(A, "hlinkClick"), tag(A, "hlinkMouseOver"), tag(A, "hlinkHover")}:
            parent = node.getparent()
            if parent is not None:
                parent.remove(node)
        else:
            for key in refs:
                del node.attrib[key]
    for rel, part in package.relationships.get(main, {}).values():
        if part and rel.get("Type") == R + "/presProps":
            pres_props = parse_xml(duplicates.read(part))
            if clean_presentation_props(pres_props, removed_shows, len(pages)):
                changes[package.names[part]] = xml_bytes(pres_props)
    if removed_shows:
        retained_slide_parts = {package.slides[page - 1].part for page in selected_pages}
        for part in retained_slide_parts:
            archive_name = package.names[part]
            raw = changes[archive_name] if archive_name in changes else package.read(part)
            cleaned = strip_removed_custom_show_actions(raw, removed_shows)
            if cleaned is not None:
                changes[archive_name] = cleaned
        for archive_name, raw in list(duplicates.additions.items()):
            if archive_name.lower().endswith(".xml") and "/slides/" in ("/" + archive_name.lower()):
                cleaned = strip_removed_custom_show_actions(raw, removed_shows)
                if cleaned is not None:
                    duplicates.additions[archive_name] = cleaned

    update_sections(presentation, ordered_ids)
    for rel, part in package.relationships.get("", {}).values():
        if part and rel.get("Type") == R + "/extended-properties":
            props = package.xml(part)
            count = props.find(tag(APP, "Slides"))
            if count is not None:
                count.text = str(len(pages))
                changes[package.names[part]] = xml_bytes(props)
    package.convert_to_presentation()
    changes.update({TYPES: xml_bytes(package.types), package.names[main]: xml_bytes(presentation),
                    package.names[package.part(rel_part(main))]: xml_bytes(relationships)})
    return changes, duplicates.additions, omitted


def strip_removed_custom_show_actions(data: bytes, removed_shows: set[str]) -> bytes | None:
    """Remove ppaction://customshow?id=... hyperlinks pointing to deleted custom shows."""
    root = parse_xml(data)
    hlink_tags = {tag(A, "hlinkClick"), tag(A, "hlinkMouseOver"), tag(A, "hlinkHover")}
    changed = False
    for node in list(root.iter()):
        if node.tag not in hlink_tags:
            continue
        action = node.get("action", "")
        if not action.lower().startswith("ppaction://customshow"):
            continue
        ids = parse_qs(urlsplit(action).query).get("id", [])
        if any(show_id in removed_shows for show_id in ids):
            parent = node.getparent()
            if parent is not None:
                parent.remove(node)
                changed = True
    return xml_bytes(root) if changed else None


def clean_presentation_props(pres_props, removed_shows: set[str], page_count: int) -> bool:
    """Replace stale showPr/custShow or out-of-range showPr/sldRg in-place with <p:sldAll/>."""
    changed = False
    for show_pr in list(pres_props.findall(tag(P, "showPr"))):
        for show_ref in list(show_pr.findall(tag(P, "custShow"))):
            if show_ref.get("id") in removed_shows:
                idx = list(show_pr).index(show_ref)
                show_pr.remove(show_ref)
                if show_pr.find(tag(P, "sldAll")) is None:
                    show_pr.insert(idx, etree.Element(tag(P, "sldAll")))
                changed = True
        for sld_rg in list(show_pr.findall(tag(P, "sldRg"))):
            try:
                st = int(sld_rg.get("st", "0"))
                end = int(sld_rg.get("end", "0"))
                valid = 1 <= st <= end <= page_count
            except ValueError:
                valid = False
            if not valid:
                idx = list(show_pr).index(sld_rg)
                show_pr.remove(sld_rg)
                if show_pr.find(tag(P, "sldAll")) is None:
                    show_pr.insert(idx, etree.Element(tag(P, "sldAll")))
                changed = True
    return changed


def check_selected_slide_warnings(package: Package, pages: list[int]) -> None:
    for page in sorted(set(pages)):
        part = package.slides[page - 1].part
        if part in package.slide_warnings:
            raise ValueError(
                f"Selected template slide {page} ({part}) has OPC errors: "
                + "; ".join(package.slide_warnings[part])
            )
        linked_notes = {
            target for rel, target in package.relationships.get(part, {}).values()
            if target is not None and rel.get("Type") == R + "/notesSlide"
        }
        for owner, rels in package.relationships.items():
            if owner and package.content_type(owner) == NOTES_SLIDE:
                if any(t == part and rel.get("Type") == R + "/slide" for rel, t in rels.values()):
                    linked_notes.add(owner)
        for notes_part in sorted(linked_notes):
            if notes_part in package.slide_warnings:
                raise ValueError(
                    f"Selected template slide {page} notes ({notes_part}) has OPC errors: "
                    + "; ".join(package.slide_warnings[notes_part])
                )


def _write_cloned_slides(
    template_path: Path,
    pages: str | Sequence[int],
    out_path: Path,
    read_fills: Callable[[int], dict[int, dict[int, str]]],
) -> tuple[Path, int]:
    if out_path.suffix.lower() != ".pptx" or same_file(template_path, out_path):
        raise ValueError("Provide a separate .pptx output")
    staged = None
    try:
        with ZipFile(template_path) as archive:
            package = Package(archive, template_path.suffix, allow_template=True, unsigned=True, tolerant_slides=True)
            selected = select_pages(pages, len(package.slides))
            count = len(selected)
            check_selected_slide_warnings(package, selected)
            changes, additions, omitted = clone(package, selected, read_fills(count))
            staged = temporary_output(out_path)
            package.write(staged, changes, additions, omit=omitted)
        with ZipFile(staged) as archive:
            if len(Package(archive, ".pptx").slides) != count:
                raise ValueError("Cloned package page count differs from --pages")
        os.replace(staged, out_path)
        return out_path, count
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


def _numeric_key(key: int | str) -> int:
    if isinstance(key, str) and key.isdecimal():
        return int(key)
    if isinstance(key, int) and not isinstance(key, bool) and key >= 0:
        return key
    raise ValueError("Fill keys must be non-negative integers or decimal strings")


def _normalize_fills(
    fills: Mapping[int | str, Mapping[int | str, str]] | None, count: int,
) -> dict[int, dict[int, str]]:
    if fills is None:
        return {}
    if not isinstance(fills, Mapping):
        raise ValueError("fills must map output page numbers to placeholder index/text mappings")
    result: dict[int, dict[int, str]] = {}
    for key, items in fills.items():
        page = _numeric_key(key)
        if not 1 <= page <= count or not isinstance(items, Mapping):
            raise ValueError(f"fills must map output page numbers in 1..{count} to placeholder index/text mappings")
        if page in result:
            raise ValueError("fills contains duplicate numeric output page numbers")
        placeholders: dict[int, str] = {}
        for idx, text in items.items():
            index = _numeric_key(idx)
            if index in placeholders:
                raise ValueError("fills contains duplicate numeric placeholder indexes")
            if not isinstance(text, str):
                raise ValueError("Fill text must be a string")
            placeholders[index] = text
        result[page] = placeholders
    return result


def clone_template_slides(
    template_path: str | Path,
    pages: str | Sequence[int],
    out_path: str | Path,
    fills: Mapping[int | str, Mapping[int | str, str]] | None = None,
) -> Path:
    """Clone 1-based source pages in order, optionally filling placeholders by output page and index.

    The source PPTX/POTX stays intact. Replace the separate PPTX output atomically after validation.
    """
    output, _ = _write_cloned_slides(
        Path(template_path), pages, Path(out_path), lambda count: _normalize_fills(fills, count),
    )
    return output


