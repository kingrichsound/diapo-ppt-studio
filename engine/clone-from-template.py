#!/usr/bin/env python3
"""Select, reorder and duplicate PPTX/POTX sample slides inside their original package."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from template_cloner import _write_cloned_slides


def read_fills(path: Path | None, count: int) -> dict[int, dict[int, str]]:
    if path is None:
        return {}
    values = json.loads(path.read_text(encoding="utf-8-sig"))
    if (not isinstance(values, dict) or any(key not in {str(i) for i in range(1, count + 1)}
            or not isinstance(items, dict)
            or any(not idx.isdecimal() or not isinstance(text, str) for idx, text in items.items())
            for key, items in values.items())):
        raise ValueError("--fill requires JSON mapping output page numbers to placeholder idx/text objects")
    normalized = {page: {int(idx): text for idx, text in items.items()} for page, items in values.items()}
    if any(len(normalized[page]) != len(items) for page, items in values.items()):
        raise ValueError("--fill contains duplicate numeric placeholder indexes")
    return {int(page): items for page, items in normalized.items()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("template", type=Path)
    parser.add_argument("--pages", required=True, help="1-based source page positions, e.g. 1,2,4,4,6")
    parser.add_argument("-o", "--out", required=True, type=Path)
    parser.add_argument("--fill", type=Path, help='Optional UTF-8 JSON, e.g. {"1":{"0":"New title"}}')
    args = parser.parse_args()
    try:
        output, count = _write_cloned_slides(
            args.template, args.pages, args.out, lambda count: read_fills(args.fill, count),
        )
        print(f"[OK] Cloned {count} slides in order {args.pages} -> {output}")
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
