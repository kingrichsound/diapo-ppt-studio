#!/usr/bin/env python3
"""Catalog masters, layouts, placeholders and sample slides in a PPTX/POTX template."""
from __future__ import annotations

import argparse
from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from zipfile import ZipFile

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from ppt_com import COM_TIMEOUT, check_preview_target, export_preview, parse_com_timeout, presentation_snapshot, preview_name
from ppt_package import P, R, TYPES, Package, parse_xml, rel_part, tag, temporary_output, xml_bytes

A = "http://schemas.openxmlformats.org/drawingml/2006/main"


def emu_to_in(value: int | None) -> float | None:
    return None if value is None else round(value / 914400, 3)


def collect_group_texts(group_shape, limit: int = 6) -> list[str]:
    texts: list[str] = []
    for child in group_shape.shapes:
        if len(texts) >= limit:
            break
        if child.shape_type == MSO_SHAPE_TYPE.GROUP:
            texts.extend(collect_group_texts(child, limit - len(texts)))
        elif child.has_text_frame:
            snippet = " ".join(child.text_frame.text.split())
            if snippet:
                texts.append(snippet[:60])
    return texts[:limit]


def first_typography(text_frame) -> dict:
    info: dict = {}
    paragraphs = list(text_frame.paragraphs)
    target_p = next((p for p in paragraphs if p.text.strip()), paragraphs[0] if paragraphs else None)
    if target_p is None:
        return info
    if target_p.alignment is not None:
        info["align"] = getattr(target_p.alignment, "name", str(target_p.alignment))
    runs = list(target_p.runs)
    target_r = next((r for r in runs if r.text.strip()), runs[0] if runs else None)
    size_pt = None
    font_name = None
    bold = None
    if target_r is not None:
        if target_r.font.size is not None:
            size_pt = round(target_r.font.size.pt, 1)
        if target_r.font.bold is not None:
            bold = bool(target_r.font.bold)
        font_name = target_r.font.name
        r_pr = target_r._r.find(tag(A, "rPr"))
        if r_pr is not None:
            if size_pt is None and r_pr.get("sz") and r_pr.get("sz").isdigit():
                size_pt = round(int(r_pr.get("sz")) / 100, 1)
            if not font_name:
                ea = r_pr.find(tag(A, "ea"))
                if ea is not None and ea.get("typeface"):
                    font_name = ea.get("typeface")
    if size_pt is None and target_p.font.size is not None:
        size_pt = round(target_p.font.size.pt, 1)
    if size_pt is None:
        p_pr = target_p._p.find(tag(A, "pPr"))
        def_rpr = p_pr.find(tag(A, "defRPr")) if p_pr is not None else None
        if def_rpr is not None and def_rpr.get("sz") and def_rpr.get("sz").isdigit():
            size_pt = round(int(def_rpr.get("sz")) / 100, 1)
    if font_name is None and target_p.font.name:
        font_name = target_p.font.name
    if bold is None and target_p.font.bold is not None:
        bold = bool(target_p.font.bold)
    if size_pt is not None:
        info["fontSizePt"] = size_pt
    if font_name:
        info["fontName"] = font_name
    if bold is not None:
        info["bold"] = bold
    return info


def describe_shape(index: int, shape) -> dict:
    raw_type = None
    try:
        raw_type = shape.shape_type
        shape_type = getattr(raw_type, "name", str(raw_type))
    except Exception:
        shape_type = "UNKNOWN"
    item: dict = {
        "index": index,
        "name": getattr(shape, "name", f"shape_{index}"),
        "type": shape_type,
        "leftIn": emu_to_in(shape.left),
        "topIn": emu_to_in(shape.top),
        "widthIn": emu_to_in(shape.width),
        "heightIn": emu_to_in(shape.height),
    }
    try:
        if shape.is_placeholder:
            item["placeholderIdx"] = shape.placeholder_format.idx
    except Exception:
        pass
    try:
        if shape.has_text_frame:
            text = " ".join(shape.text_frame.text.split())
            if text:
                item["text"] = text[:100]
            item.update(first_typography(shape.text_frame))
    except Exception:
        pass
    try:
        if raw_type == MSO_SHAPE_TYPE.GROUP:
            item["childCount"] = len(shape.shapes)
            group_texts = collect_group_texts(shape)
            if group_texts:
                item["groupTexts"] = group_texts
    except Exception:
        pass
    try:
        if shape.has_table:
            item["tableRows"] = len(shape.table.rows)
            item["tableCols"] = len(shape.table.columns)
    except Exception:
        pass
    return item


def master_theme(master) -> dict:
    theme = master.part.part_related_by(R + "/theme")
    scheme = parse_xml(theme.blob).find(".//" + tag(A, "clrScheme"))
    colors = {}
    if scheme is not None:
        for item in scheme:
            rgb = item.find(tag(A, "srgbClr"))
            system = item.find(tag(A, "sysClr"))
            value = rgb.get("val") if rgb is not None else system.get("lastClr") if system is not None else None
            if value:
                colors[item.tag.split("}")[-1]] = "#" + value.upper()
    return {"themePart": str(theme.partname), "themeColors": colors}


def describe_layout(layout, master_index, layout_index) -> dict:
    return {
        "masterIndex": master_index,
        "layoutIndex": layout_index,
        "index": layout_index,
        "id": str(layout.part.partname),
        "name": layout.name,
        "placeholders": [{
            "idx": ph.placeholder_format.idx,
            "type": str(ph.placeholder_format.type),
            "name": ph.name,
            "leftIn": emu_to_in(ph.left),
            "topIn": emu_to_in(ph.top),
            "widthIn": emu_to_in(ph.width),
            "heightIn": emu_to_in(ph.height),
        } for ph in layout.placeholders],
    }


def inspect_template(path: Path, no_preview: bool, timeout: float) -> None:
    preview = None if no_preview else path.parent / "preview" / preview_name(path)
    if preview is not None:
        check_preview_target(path, preview)
    with presentation_snapshot(path, allow_template=True) as snapshot:
        inspect_snapshot(path, snapshot, preview, timeout)


def open_healthy_presentation(package: Package) -> tuple[Presentation, dict[int, int]]:
    """Open a template safely, filtering out slides with unparseable XML/rels if needed.

    Returns (Presentation, mapping from original 1-based slide number -> index in deck.slides).
    """
    healthy_indices: list[int] = []
    bad_rids: set[str] = set()
    bad_parts: set[str] = set()
    for idx, sample in enumerate(package.slides, 1):
        if sample.part in package.slide_warnings:
            bad_rids.add(sample.rid)
            bad_parts.add(sample.part)
        else:
            healthy_indices.append(idx)

    if not bad_parts:
        deck = package.open_template()
        return deck, {number: number - 1 for number in range(1, len(package.slides) + 1)}

    # Build an in-memory filtered package excluding flagged slides so python-pptx never crashes on bad XML.
    pres = deepcopy(package.presentation)
    sld_lst = pres.find(tag(P, "sldIdLst"))
    if sld_lst is not None:
        for node in list(sld_lst):
            if node.get(tag(R, "id")) in bad_rids:
                sld_lst.remove(node)
    rels_part = package.part(rel_part(package.main))
    rels = package.xml(rels_part)
    for node in list(rels):
        if node.get("Id") in bad_rids:
            rels.remove(node)
    package.convert_to_presentation()
    types_copy = deepcopy(package.types)
    omit = set()
    for part in bad_parts:
        for candidate in (part, rel_part(part)):
            canonical = package.case_names.get(candidate.casefold())
            if canonical is not None:
                omit.add(package.names[canonical])
    for ov in list(types_copy):
        if ov.get("PartName", "").lstrip("/").casefold() in {p.casefold() for p in omit}:
            types_copy.remove(ov)
    changes = {
        TYPES: xml_bytes(types_copy),
        package.names[package.main]: xml_bytes(pres),
        package.names[rels_part]: xml_bytes(rels),
    }
    stream = BytesIO()
    package.write(stream, changes, omit=omit)
    stream.seek(0)
    deck = Presentation(stream)
    return deck, {orig_num: new_idx for new_idx, orig_num in enumerate(healthy_indices)}


def inspect_snapshot(path: Path, snapshot: Path, preview: Path | None, timeout: float) -> None:
    with ZipFile(snapshot) as archive:
        package = Package(archive, snapshot.suffix, tolerant_slides=True)
        sample_parts = package.slides
        slide_warnings = package.slide_warnings
        deck, healthy_map = open_healthy_presentation(package)
    width, height = emu_to_in(deck.slide_width), emu_to_in(deck.slide_height)
    ratio = deck.slide_width / deck.slide_height
    aspect = "16:9" if abs(ratio - 16 / 9) < 0.08 else "4:3" if abs(ratio - 4 / 3) < 0.08 else f"{ratio:.3f}:1"
    masters = []
    layouts = {}
    for master_index, master in enumerate(deck.slide_masters):
        master_layouts = [describe_layout(layout, master_index, layout_index)
                          for layout_index, layout in enumerate(master.slide_layouts)]
        master_id = str(master.part.partname)
        for layout in master_layouts:
            layout["masterId"] = master_id
            layouts[layout["id"]] = layout
        masters.append({"index": master_index, "id": master_id, **master_theme(master), "layouts": master_layouts})

    slides = []
    all_warnings = []
    for number, sample in enumerate(sample_parts, 1):
        warnings = list(slide_warnings.get(sample.part, ()))
        if number in healthy_map:
            try:
                slide = deck.slides[healthy_map[number]]
                layout = layouts[str(slide.slide_layout.part.partname)]
                texts = [" ".join(shape.text_frame.text.split()) for shape in slide.shapes if shape.has_text_frame]
                shapes = [describe_shape(idx, shape) for idx, shape in enumerate(slide.shapes)]
                entry = {
                    "slideNumber": number,
                    "slideId": slide.slide_id,
                    "slidePart": "/" + sample.part,
                    "masterIndex": layout["masterIndex"],
                    "masterId": layout["masterId"],
                    "layoutIndex": layout["layoutIndex"],
                    "layoutId": layout["id"],
                    "layoutName": layout["name"],
                    "shapeCount": len(slide.shapes),
                    "sampleTexts": [text[:80] for text in texts if text][:5],
                    "shapes": shapes,
                }
            except Exception as exc:
                warnings.append(str(exc))
                entry = {
                    "slideNumber": number,
                    "slideId": sample.id,
                    "slidePart": "/" + sample.part,
                    "shapeCount": 0,
                    "sampleTexts": [],
                    "shapes": [],
                }
        else:
            entry = {
                "slideNumber": number,
                "slideId": sample.id,
                "slidePart": "/" + sample.part,
                "shapeCount": 0,
                "sampleTexts": [],
                "shapes": [],
            }
        if warnings:
            entry["warnings"] = warnings
            for msg in warnings:
                formatted = f"Slide {number} ({sample.part}): {msg} (skip when cloning)"
                all_warnings.append(formatted)
                print(f"[WARN] {formatted}")
        slides.append(entry)
    for part, messages in slide_warnings.items():
        if not any(sample.part == part for sample in sample_parts):
            for msg in messages:
                formatted = f"{part}: {msg}"
                all_warnings.append(formatted)
                print(f"[WARN] {formatted}")
    report = {
        "templateFile": path.name, "widthIn": width, "heightIn": height, "aspect": aspect,
        "masterCount": len(masters), "layoutCount": len(layouts), "existingSlideCount": len(slides),
        "themeColors": masters[0]["themeColors"] if masters else {},
        "warnings": all_warnings,
        "masters": masters, "layouts": list(layouts.values()), "existingSlides": slides,
    }

    target = path.with_name(preview_name(path) + ".template-map.json")
    staged = temporary_output(target)
    try:
        staged.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(staged, target)
    finally:
        staged.unlink(missing_ok=True)
    print(f"[OK] Template map: {target}")
    print(f"     {width}in x {height}in ({aspect}), {len(masters)} masters, {len(layouts)} layouts, {len(slides)} sample slides")

    if preview is not None:
        stats = export_preview(snapshot, path, preview, len(slides), 1280, timeout)
        if stats is None:
            print("[INFO] PowerPoint preview skipped: Windows COM is unavailable.")
        else:
            print(f"[OK] Preview exported (OPC={len(slides)}, COM={stats['slides']}, PNG={stats['exported']}): {preview}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("template", type=Path)
    parser.add_argument("--no-preview", action="store_true")
    parser.add_argument("--com-timeout", type=parse_com_timeout, default=COM_TIMEOUT,
                        help="PowerPoint execution deadline in seconds (default: 180)")
    args = parser.parse_args()
    try:
        inspect_template(args.template, args.no_preview, args.com_timeout)
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
