#!/usr/bin/env python3
"""Export slide dimensions and top-level shape geometry JSON for the Studio UI overlay."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from zipfile import ZipFile

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from ppt_package import Package, tag

A = "http://schemas.openxmlformats.org/drawingml/2006/main"


def emu_to_in(value: int | None) -> float | None:
    # Horizontal and vertical connectors have a real zero extent on one axis.
    return None if value is None else round(value / 914400, 3)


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
    if target_r is not None:
        if target_r.font.size is not None:
            info["fontSizePt"] = round(target_r.font.size.pt, 1)
        else:
            r_pr = target_r._r.find(tag(A, "rPr"))
            if r_pr is not None and r_pr.get("sz") and r_pr.get("sz").isdigit():
                info["fontSizePt"] = round(int(r_pr.get("sz")) / 100, 1)
    return info


def describe_shape(index: int, shape) -> dict:
    raw_type = None
    try:
        raw_type = shape.shape_type
        shape_type = getattr(raw_type, "name", str(raw_type))
    except Exception:
        shape_type = "UNKNOWN"
    name = getattr(shape, "name", f"shape_{index}")
    item: dict = {
        "index": index,
        "name": name,
        "type": shape_type,
        "isAnchor": name.startswith("!!"),
        "leftIn": emu_to_in(shape.left),
        "topIn": emu_to_in(shape.top),
        "widthIn": emu_to_in(shape.width),
        "heightIn": emu_to_in(shape.height),
    }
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
    except Exception:
        pass
    try:
        if shape.has_table:
            item["tableRows"] = len(shape.table.rows)
            item["tableCols"] = len(shape.table.columns)
    except Exception:
        pass
    return item


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deck", type=Path)
    parser.add_argument("--slide", type=int, default=0, help="Optional 1-based slide number (0 = all)")
    args = parser.parse_args()
    try:
        with ZipFile(args.deck) as archive:
            pkg = Package(archive, args.deck.suffix, allow_template=True, tolerant_slides=True)
            deck = pkg.open_template()
        width_in = emu_to_in(deck.slide_width) or 13.333
        height_in = emu_to_in(deck.slide_height) or 7.5
        slides_out = []
        for num, slide in enumerate(deck.slides, 1):
            if args.slide and num != args.slide:
                continue
            shapes = [describe_shape(idx, sh) for idx, sh in enumerate(slide.shapes)]
            slides_out.append({"slideNumber": num, "shapes": shapes})
        print(json.dumps({
            "widthIn": width_in,
            "heightIn": height_in,
            "slideCount": len(deck.slides),
            "slides": slides_out,
        }, ensure_ascii=False))
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
