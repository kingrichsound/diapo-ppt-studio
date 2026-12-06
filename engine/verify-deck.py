#!/usr/bin/env python3
"""Verify the OPC graph, then open and export the presentation in PowerPoint."""
import argparse
from pathlib import Path
import sys
from zipfile import ZipFile

from ppt_com import (
    COM_TIMEOUT,
    check_preview_target,
    export_preview,
    parse_com_timeout,
    parse_slide_selection,
    presentation_snapshot,
    preview_name,
)
from ppt_package import Package


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deck", type=Path)
    parser.add_argument("--out", type=Path, help="Base directory for per-deck previews")
    parser.add_argument("--width", type=int, default=1600, help="PNG export width, 64..4096 pixels (default: 1600)")
    parser.add_argument("--slides", default="", help="Optional slide subset for fast iteration, e.g. 10 or 3,8-10")
    parser.add_argument("--com-timeout", type=parse_com_timeout, default=COM_TIMEOUT,
                        help="PowerPoint execution deadline in seconds (default: 180)")
    args = parser.parse_args()
    if not 64 <= args.width <= 4096:
        parser.error("--width must be in 64..4096 pixels")
    try:
        target = (args.out or args.deck.parent / "preview") / preview_name(args.deck)
        check_preview_target(args.deck, target)
        with presentation_snapshot(args.deck) as snapshot:
            with ZipFile(snapshot) as archive:
                bad = archive.testzip()
                if bad is not None:
                    raise ValueError(f"Corrupt ZIP entry: {bad}")
                package = Package(archive, snapshot.suffix)
                count = len(package.slides)
                print(f"[OK] OPC valid: {len(package.names)} parts, {package.xml_count} XML/RELS, "
                      f"{count} slides in p:sldIdLst, 0 broken relationships", flush=True)
            selected = parse_slide_selection(args.slides, count) if args.slides else None
            report = export_preview(snapshot, args.deck, target, count, args.width, args.com_timeout, selected)
        if report is None:
            print("[INFO] PowerPoint visual verification skipped: Windows COM is unavailable.")
            return
        print(f"[OK] PowerPoint Open2007 (OpenAndRepair=False): OPC={count}, "
              f"COM={report['slides']}, PNG={report['exported']}, Morph={report['morphTransitions']}, "
              f"{report['widthPx']}x{report['heightPx']}")
        if selected is not None:
            print(f"[INFO] Partial preview exported for slide(s) {args.slides}. Run full 'npm run verify' before final delivery.")
        print(f"[OK] Preview: {target}")
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
