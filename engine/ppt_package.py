"""Read and validate the OPC graph shared by the presentation tools."""
from __future__ import annotations

from copy import copy
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
import os
import posixpath
import re
import tempfile
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile

from lxml import etree

P = "http://schemas.openxmlformats.org/presentationml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = "http://schemas.openxmlformats.org/package/2006/content-types"
TYPES = "[Content_Types].xml"
PRESENTATION = "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"
TEMPLATE = "application/vnd.openxmlformats-officedocument.presentationml.template.main+xml"
SLIDE = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml"
NOTES_SLIDE = "application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"
SLIDE_LAYOUT = "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"
REL_TYPE = "application/vnd.openxmlformats-package.relationships+xml"


def tag(namespace: str, name: str) -> str:
    return f"{{{namespace}}}{name}"


def parse_xml(data: bytes):
    root = etree.fromstring(data, etree.XMLParser(resolve_entities=False, no_network=True))
    if root.getroottree().docinfo.doctype:
        raise ValueError("DTD declarations are prohibited in OPC XML")
    return root


def xml_bytes(root) -> bytes:
    return etree.tostring(root, encoding="UTF-8", xml_declaration=True, standalone=True)


def decode_path(value: str, *, physical_name: bool = False) -> str:
    if (re.search(r"%(?![0-9a-f]{2})|%2f|%5c", value, re.I)
            or "\\" in value or any(ord(c) < 32 for c in value)
            or (not physical_name and " " in value)):
        raise ValueError("Invalid OPC part URI")
    decoded = unquote(value, errors="strict")
    if any(ord(c) < 32 or ord(c) == 127 for c in decoded):
        raise ValueError("Invalid OPC part URI")
    if any(raw != part and part in {".", ".."}
           for raw, part in zip(value.split("/"), decoded.split("/"), strict=True)):
        raise ValueError("Encoded dot segment in OPC part URI")
    return decoded


def resolve_target(owner: str, target: str) -> str:
    if not target or target.startswith("//") or any(ord(c) <= 32 for c in target):
        raise ValueError("Invalid internal OPC relationship target")
    uri = urlsplit(target)
    if uri.scheme or uri.netloc or uri.query:
        raise ValueError("Invalid internal OPC relationship URI")
    if not uri.path and uri.fragment and owner:
        return owner
    path = decode_path(uri.path)
    if not path or path.endswith("/"):
        raise ValueError("Invalid internal OPC relationship path")
    segments = [] if path.startswith("/") or not owner else owner.split("/")[:-1]
    for segment in path.removeprefix("/").split("/"):
        if segment == "..":
            if not segments:
                raise ValueError("OPC relationship target escapes the package root")
            segments.pop()
        elif segment == "":
            raise ValueError("Empty segment in internal OPC relationship path")
        elif segment != ".":
            segments.append(segment)
    if not segments:
        raise ValueError("OPC relationship points to the package root")
    return "/".join(segments)


def rel_part(owner: str) -> str:
    if not owner:
        return "_rels/.rels"
    folder, name = posixpath.split(owner)
    return posixpath.join(folder, "_rels", name + ".rels")


def rel_owner(name: str) -> str:
    if name == "_rels/.rels":
        return ""
    folder, basename = posixpath.split(name)
    if posixpath.basename(folder) != "_rels" or basename == ".rels":
        raise ValueError(f"Invalid relationship part name: {name}")
    return posixpath.join(posixpath.dirname(folder), basename.removesuffix(".rels"))


@dataclass(frozen=True)
class Slide:
    id: int
    rid: str
    part: str


class Package:
    def __init__(self, archive: ZipFile, suffix: str, *, allow_template: bool = False,
                 unsigned: bool = False, tolerant_slides: bool = False):
        self.archive = archive
        self.slide_warnings: dict[str, list[str]] = {}
        entries = [info for info in archive.infolist() if not info.is_dir()]
        self.names = {}
        folded = set()
        for info in entries:
            name = decode_path(info.filename, physical_name=True)
            if any(not segment or segment in {".", ".."} for segment in name.split("/")):
                raise ValueError(f"Invalid OPC entry: {info.filename}")
            key = name.casefold()
            if key in folded:
                raise ValueError(f"Duplicate OPC part: {info.filename}")
            folded.add(key)
            self.names[name] = info.filename
        self.case_names = {name.casefold(): name for name in self.names}
        self.relationships = {}
        if unsigned:
            self.require_unsigned()
        if TYPES not in self.names:
            raise ValueError(f"Missing {TYPES}")
        self.types = self.xml(TYPES)
        if self.types.tag != tag(CT, "Types"):
            raise ValueError(f"Invalid {TYPES} root")
        self.defaults = {}
        self.overrides = {}
        for child in self.types:
            if not isinstance(child.tag, str):
                continue
            content_type = child.get("ContentType")
            if not content_type or "/" not in content_type:
                raise ValueError(f"Invalid OPC content type in {TYPES}")
            if child.tag == tag(CT, "Default"):
                key = child.get("Extension", "").lower()
                if not key or key in self.defaults:
                    raise ValueError("Invalid or duplicate OPC Default extension")
                self.defaults[key] = content_type
            elif child.tag == tag(CT, "Override"):
                part = child.get("PartName", "")
                if not part.startswith("/") or "#" in part or "?" in part:
                    raise ValueError("Invalid OPC Override PartName")
                key = decode_path(part[1:]).casefold()
                if key not in self.case_names or key in self.overrides:
                    raise ValueError("Missing part or duplicate OPC Override")
                self.overrides[key] = child
            else:
                raise ValueError(f"Unexpected element in {TYPES}")

        self.xml_count = 1
        for name in self.names:
            if name == TYPES:
                continue
            content_type = self.content_type(name)
            if not content_type:
                raise ValueError(f"Missing OPC content type for {name}")
            if name.lower().endswith(".rels") or content_type == REL_TYPE:
                if not name.endswith(".rels") or content_type != REL_TYPE:
                    raise ValueError(f"Invalid OPC relationship part: {name}")
                owner = rel_owner(name)
                if owner:
                    owner = self.part(owner)
                owner_tolerant = tolerant_slides and bool(owner) and self.content_type(owner) in {SLIDE, NOTES_SLIDE}
                try:
                    root = self.xml(name)
                except (ValueError, etree.XMLSyntaxError) as exc:
                    if owner_tolerant:
                        self.slide_warnings.setdefault(owner, []).append(f"{name}: {exc}")
                        self.relationships[owner] = {}
                        continue
                    raise
                self.xml_count += 1
                if root.tag != tag(REL, "Relationships") or owner in self.relationships:
                    if owner_tolerant and owner not in self.relationships:
                        self.slide_warnings.setdefault(owner, []).append(f"Invalid OPC relationships root: {name}")
                        self.relationships[owner] = {}
                        continue
                    raise ValueError(f"Invalid OPC relationships root: {name}")
                relationships = {}
                for rel in root:
                    if not isinstance(rel.tag, str):
                        continue
                    rid = rel.get("Id")
                    if (rel.tag != tag(REL, "Relationship") or not rid or rid in relationships
                            or not rel.get("Type") or not rel.get("Target")):
                        if owner_tolerant:
                            self.slide_warnings.setdefault(owner, []).append(
                                f"Malformed relationship or duplicate relationship ID in {name}"
                            )
                            continue
                        raise ValueError(f"Malformed relationship or duplicate relationship ID in {name}")
                    mode = rel.get("TargetMode", "Internal")
                    if mode not in {"Internal", "External"}:
                        if owner_tolerant:
                            self.slide_warnings.setdefault(owner, []).append(f"Invalid TargetMode in {name} ({rid})")
                            continue
                        raise ValueError(f"Invalid TargetMode in {name}")
                    uri = rel.get("Target")
                    if mode == "External" and any(ord(char) <= 32 for char in uri):
                        if owner_tolerant:
                            self.slide_warnings.setdefault(owner, []).append(
                                f"Invalid external relationship URI in {name} ({rid})"
                            )
                            relationships[rid] = (rel, None)
                            continue
                        raise ValueError(f"Invalid external relationship URI in {name}")
                    if mode == "External":
                        target = None
                    else:
                        try:
                            target = self.part(resolve_target(owner, uri))
                        except ValueError as exc:
                            if owner_tolerant:
                                self.slide_warnings.setdefault(owner, []).append(f"{name} ({rid}): {exc}")
                                target = None
                            else:
                                raise
                    relationships[rid] = (rel, target)
                self.relationships[owner] = relationships
            elif name.lower().endswith(".xml") or content_type.endswith(("+xml", "/xml")):
                try:
                    self.xml(name)
                except (ValueError, etree.XMLSyntaxError) as exc:
                    if tolerant_slides and content_type in {SLIDE, NOTES_SLIDE}:
                        self.slide_warnings.setdefault(name, []).append(str(exc))
                        continue
                    raise
                self.xml_count += 1
        if unsigned:
            self.require_unsigned()

        documents = [(rel, part) for rel, part in self.relationships.get("", {}).values()
                     if rel.get("Type") == f"{R}/officeDocument"]
        if len(documents) != 1 or documents[0][1] is None:
            raise ValueError("Expected one internal officeDocument relationship")
        self.main = documents[0][1]
        expected = {".pptx": PRESENTATION, ".potx": TEMPLATE}.get(suffix.lower())
        if expected is None or (expected == TEMPLATE and not allow_template):
            raise ValueError("This command requires a .pptx presentation" + (" or a .potx template" if allow_template else ""))
        self.is_template = expected == TEMPLATE
        if self.content_type(self.main) != expected:
            raise ValueError(f"Main OPC content type does not match {suffix.lower()}")
        self.presentation = self.xml(self.main)
        if self.presentation.tag != tag(P, "presentation"):
            raise ValueError("Invalid presentation XML root")
        slide_lists = self.presentation.findall(tag(P, "sldIdLst"))
        if len(slide_lists) > 1:
            raise ValueError("Duplicate p:sldIdLst")
        self.slide_list = slide_lists[0] if slide_lists else None
        self.slides = []
        seen_ids = set()
        seen_slides = set()
        for node in self.slide_list if self.slide_list is not None else ():
            if not isinstance(node.tag, str):
                continue
            rid = node.get(tag(R, "id"))
            slide_id = int(node.get("id", "-1"))
            rel, part = self.relationships.get(self.main, {}).get(rid, (None, None))
            if (node.tag != tag(P, "sldId") or not 256 <= slide_id < 2**31
                    or slide_id in seen_ids or part is None or part in seen_slides
                    or rel.get("Type") != f"{R}/slide" or self.content_type(part) != SLIDE):
                raise ValueError("Invalid or duplicate slide in p:sldIdLst")
            seen_ids.add(slide_id)
            seen_slides.add(part)
            self.slides.append(Slide(slide_id, rid, part))
        for part in self.names:
            if self.content_type(part) == SLIDE:
                if tolerant_slides:
                    try:
                        self.check_slide(part)
                    except (ValueError, etree.XMLSyntaxError) as exc:
                        self.slide_warnings.setdefault(part, []).append(str(exc))
                else:
                    self.check_slide(part)

    def check_slide(self, part: str) -> None:
        relationships = self.relationships.get(part, {})
        layouts = [target for rel, target in relationships.values()
                   if rel.get("Type") == f"{R}/slideLayout"]
        if len(layouts) != 1 or layouts[0] is None or self.content_type(layouts[0]) != SLIDE_LAYOUT:
            raise ValueError(f"Slide must have exactly one internal slideLayout relationship: {part}")
        root = self.xml(part)
        if root.tag != tag(P, "sld"):
            raise ValueError(f"Invalid slide XML root: {part}")
        check_attributes = {tag(R, name) for name in ("id", "embed", "link")}
        hyperlink = {"hlinkClick", "hlinkMouseOver", "hlinkHover"}
        for node in root.iter():
            for key, rid in node.attrib.items():
                if key not in check_attributes or rid in relationships:
                    continue
                # PowerPoint represents built-in navigation actions with an empty relationship ID.
                if (not rid and key == tag(R, "id") and etree.QName(node).localname in hyperlink
                        and node.get("action", "").startswith("ppaction://")):
                    continue
                raise ValueError(f"Unresolved {etree.QName(key).localname} relationship in slide: {part}")

    def part(self, name: str) -> str:
        canonical = self.case_names.get(name.casefold())
        if canonical is None or canonical == TYPES:
            raise ValueError(f"Broken OPC relationship or missing part: {name}")
        return canonical

    def read(self, name: str) -> bytes:
        return self.archive.read(self.names[name])

    def xml(self, name: str):
        return parse_xml(self.read(name))

    def content_type(self, name: str) -> str | None:
        override = self.overrides.get(name.casefold())
        return (override.get("ContentType") if override is not None
                else self.defaults.get(posixpath.basename(name).rpartition(".")[2].lower()))

    def require_unsigned(self) -> None:
        if (any(name.lower().startswith("_xmlsignatures/") for name in self.names)
                or any("/digital-signature/origin" in rel.get("Type")
                       for rel, _ in self.relationships.get("", {}).values())):
            raise ValueError("Digitally signed package. Use an unsigned copy before editing it.")

    def convert_to_presentation(self) -> None:
        if self.is_template:
            override = self.overrides.get(self.main.casefold())
            if override is None:
                override = etree.SubElement(self.types, tag(CT, "Override"),
                                            PartName="/" + self.names[self.main])
            override.set("ContentType", PRESENTATION)

    def write(self, output, changes: dict[str, bytes], additions: dict[str, bytes] | None = None,
              *, omit: set[str] | None = None) -> None:
        with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
            for info in self.archive.infolist():
                if omit and info.filename in omit:
                    continue
                if info.filename in changes:
                    data = changes[info.filename]
                else:
                    data = self.archive.read(info)
                archive.writestr(copy(info), data)
            for name, data in (additions or {}).items():
                archive.writestr(name, data)


    def open_template(self):
        """Convert POTX in memory before loading it with python-pptx."""
        from pptx import Presentation

        if self.is_template:
            self.convert_to_presentation()
            stream = BytesIO()
            self.write(stream, {TYPES: xml_bytes(self.types)})
            stream.seek(0)
            return Presentation(stream)
        return Presentation(self.archive.filename)


def load_template(path: Path):
    with ZipFile(path) as source:
        return Package(source, path.suffix, allow_template=True, unsigned=True).open_template()


def temporary_output(path: Path):
    """Stage package writes beside their final destination for atomic replacement."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=path.suffix, delete=False) as stream:
        return Path(stream.name)


def same_file(left: Path, right: Path) -> bool:
    return left.resolve() == right.resolve() or (right.exists() and os.path.samefile(left, right))
