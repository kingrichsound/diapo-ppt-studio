"""Serialize PowerPoint automation and publish only complete visual previews."""
from __future__ import annotations

from contextlib import contextmanager
from hashlib import file_digest
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from zipfile import ZipFile

from PIL import Image, ImageDraw

from ppt_package import Package, TYPES, xml_bytes

SCRIPTS = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ["AGY_PPT_DATA_DIR"]).resolve() if os.environ.get("AGY_PPT_DATA_DIR") else SCRIPTS.parent
CACHE = DATA_DIR / ".cache"
MARKER = ".agy-ppt-preview"
LEGACY_MARKER = b"AGY PPT Studio preview v1\n"
PREVIEW_VERSION = 2
COM_TIMEOUT = 180


def parse_com_timeout(value: str) -> float:
    seconds = float(value)
    if not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("COM timeout must be positive and finite")
    return seconds


def parse_slide_selection(spec: str, total: int) -> list[int]:
    selected: set[int] = set()
    for token in spec.split(","):
        match = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", token.strip())
        if not match:
            raise ValueError(f"Invalid slide selector: {token!r}")
        start, end = int(match[1]), int(match[2] or match[1])
        if not 1 <= start <= end <= total:
            raise ValueError(f"Slide selector {token!r} is out of bounds (1..{total})")
        selected.update(range(start, end + 1))
    if not selected:
        raise ValueError("Slide selector cannot be empty")
    return sorted(selected)


@contextmanager
def com_lock():
    import msvcrt

    CACHE.mkdir(exist_ok=True)
    with (CACHE / "powerpoint-com.lock").open("a+b") as stream:
        deadline = time.monotonic() + 180
        while True:
            stream.seek(0)
            try:
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise TimeoutError("Timed out waiting for the studio PowerPoint COM lock")
                time.sleep(0.2)
        try:
            yield
        finally:
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)


def build_contact_sheet(images: list[Path], target: Path, *, labels: list[int] | None = None) -> None:
    if not images:
        return
    cols, pad, header = 3, 18, 34
    # Cap the sheet dimensions for long decks while keeping all numbered thumbnails.
    rows = (len(images) + cols - 1) // cols
    with Image.open(images[0]) as first:
        ratio = first.height / first.width
    cell_w = max(32, min(640, int((16000 / rows - header - pad) / ratio)))
    cell_h = max(1, round(cell_w * ratio))
    with Image.new("RGB", (pad + cols * (cell_w + pad),
                          pad + rows * (cell_h + header + pad)), (242, 244, 248)) as sheet:
        draw = ImageDraw.Draw(sheet)
        for index, image in enumerate(images):
            row, col = divmod(index, cols)
            x, y = pad + col * (cell_w + pad), pad + row * (cell_h + header + pad)
            label = labels[index] if labels is not None and index < len(labels) else index + 1
            draw.text((x, y + 8), str(label), fill=(30, 41, 59))
            with Image.open(image) as png:
                thumb = png.convert("RGB").resize((cell_w, cell_h), Image.Resampling.LANCZOS)
                sheet.paste(thumb, (x, y + header))
        sheet.save(target, quality=88)


def preview_name(path: Path) -> str:
    return f"{path.stem}-{path.suffix[1:].lower()}"


def ordinary_path(path: Path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if (stat.S_ISLNK(info.st_mode)
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError(f"Preview path cannot use a symlink or reparse point: {path}")
    return info


def preview_file(name: str) -> bool:
    return name == "contact-sheet.jpg" or re.fullmatch(r"slide-[0-9]+\.png", name) is not None


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def read_preview_manifest(target: Path) -> dict[str, str]:
    marker = target / MARKER
    info = ordinary_path(marker)
    if info is None or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Preview directory is not marked as managed: {target}")
    data = marker.read_bytes()
    if data == LEGACY_MARKER:
        raise ValueError(f"Legacy preview marker has no file hashes: {target}. Choose a new --out directory.")
    try:
        manifest = json.loads(data)
    except (ValueError, RecursionError):
        raise ValueError(f"Invalid preview manifest: {marker}") from None
    files = manifest.get("files") if isinstance(manifest, dict) else None
    if (not isinstance(files, dict) or manifest.get("version") != PREVIEW_VERSION
            or any(not preview_file(name) or not isinstance(digest, str)
                   or not re.fullmatch(r"[0-9a-f]{64}", digest) for name, digest in files.items())):
        raise ValueError(f"Invalid preview manifest: {marker}")
    return files


def check_managed_file(path: Path, files: dict[str, str]) -> bool:
    info = ordinary_path(path)
    if info is None:
        return False
    if path.name not in files or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Preview directory contains an unmanaged entry: {path}")
    if sha256(path) != files[path.name]:
        raise ValueError(f"Preview file SHA-256 mismatch, refusing to overwrite or delete: {path}")
    return True


def check_preview_target(source: Path, target: Path):
    actual = target.resolve()
    studio = SCRIPTS.parent
    if (source.resolve().is_relative_to(actual) or studio.is_relative_to(actual)
            or DATA_DIR.is_relative_to(actual)
            or Path.home().resolve().is_relative_to(actual)
            or any(actual.is_relative_to(studio / name) for name in (".git", ".venv", "tools"))):
        raise ValueError("Preview destination overlaps the source or a protected directory")
    for path in reversed((target.absolute(), *target.absolute().parents)):
        info = ordinary_path(path)
        if info is not None and not stat.S_ISDIR(info.st_mode):
            raise ValueError(f"Preview path is not a directory: {path}")
    info = ordinary_path(target)
    if info is None:
        return None
    files = read_preview_manifest(target)
    for entry in target.iterdir():
        if entry.name != MARKER:
            check_managed_file(entry, files)
    return info, files


def verify_preview_dir(target: Path, identity: os.stat_result) -> None:
    current = ordinary_path(target)
    if current is None or not os.path.samestat(identity, current) or target.absolute() != target.resolve():
        raise ValueError("Preview directory changed while publishing")


def publish_preview(staged: Path, source: Path, target: Path, *, partial: bool = False,
                    expected_slides: int | None = None) -> None:
    updates = {}
    for entry in staged.iterdir():
        details = ordinary_path(entry)
        if (details is None or not preview_file(entry.name)
                or not stat.S_ISREG(details.st_mode) or details.st_nlink != 1):
            raise ValueError(f"Invalid file in preview staging: {entry.name}")
        updates[entry.name] = sha256(entry)
    staged_marker = staged / MARKER
    managed = check_preview_target(source, target)
    if managed is None:
        manifest = {"version": PREVIEW_VERSION, "files": updates}
        staged_marker.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        os.rename(staged, target)
        return

    identity, previous = managed
    if partial and expected_slides is not None:
        stale = []
        for name in previous:
            match = re.fullmatch(r"slide-(\d+)\.png", name)
            if match and int(match[1]) > expected_slides:
                stale.append(name)
        if stale:
            raise ValueError(
                f"Existing preview contains out-of-range slide(s) ({', '.join(sorted(stale))}) for a "
                f"{expected_slides}-slide deck. Run full 'npm run verify' without --slides."
            )
    if partial and "contact-sheet.jpg" in previous and "contact-sheet.jpg" not in updates:
        combined_slides = []
        for name in set(previous) | set(updates):
            match = re.fullmatch(r"slide-(\d+)\.png", name)
            if not match:
                continue
            src = (staged / name) if name in updates else (target / name)
            if src.is_file():
                combined_slides.append((int(match[1]), src))
        combined_slides.sort(key=lambda item: item[0])
        if combined_slides:
            sheet_path = staged / "contact-sheet.jpg"
            build_contact_sheet(
                [img for _, img in combined_slides],
                sheet_path,
                labels=[num for num, _ in combined_slides],
            )
            updates["contact-sheet.jpg"] = sha256(sheet_path)

    final_files = {**previous, **updates} if partial else updates
    manifest = {"version": PREVIEW_VERSION, "files": final_files}
    staged_marker.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    plan_names = list(dict.fromkeys([*updates, MARKER])) if partial else list(dict.fromkeys([*updates, *previous, MARKER]))
    backup_candidates = [name for name in previous if (not partial or name in updates)]

    backup = Path(tempfile.mkdtemp(prefix=".ppt-backup-", dir=target.parent))
    keep_backup = False
    try:
        verify_preview_dir(target, identity)
        if read_preview_manifest(target) != previous:
            raise ValueError(f"Preview manifest changed while publishing: {target / MARKER}")
        shutil.copyfile(target / MARKER, backup / MARKER)
        backed_up = {MARKER}
        for name in backup_candidates:
            verify_preview_dir(target, identity)
            path = target / name
            if check_managed_file(path, previous):
                shutil.copyfile(path, backup / name)
                if sha256(backup / name) != previous[name]:
                    raise ValueError(f"Preview file changed while backing up: {path}")
                backed_up.add(name)

        applied: list[tuple[str, bool]] = []
        try:
            for name in plan_names:
                verify_preview_dir(target, identity)
                path = target / name
                if name == MARKER:
                    if read_preview_manifest(target) != previous:
                        raise ValueError(f"Preview manifest changed while publishing: {path}")
                    os.replace(staged_marker, path)
                    applied.append((MARKER, True))
                    continue
                exists = check_managed_file(path, previous)
                if exists and name not in backed_up:
                    raise ValueError(f"Preview file appeared while publishing: {path}")
                if name in updates:
                    if exists:
                        os.replace(staged / name, path)
                    else:
                        os.rename(staged / name, path)
                    applied.append((name, exists))
                elif exists:
                    path.unlink()
                    applied.append((name, True))
        except BaseException as exc:
            rollback_errors = []
            if applied:
                try:
                    verify_preview_dir(target, identity)
                except Exception as dir_exc:
                    rollback_errors.append(str(dir_exc))
                else:
                    for name, had_backup in reversed(applied):
                        try:
                            verify_preview_dir(target, identity)
                            path = target / name
                            info = ordinary_path(path)
                            if info is not None and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
                                raise ValueError(f"Preview entry is no longer an ordinary file: {path}")
                            if had_backup:
                                os.replace(backup / name, path)
                            elif info is not None:
                                path.unlink(missing_ok=True)
                        except Exception as rb_exc:
                            rollback_errors.append(f"{name}: {rb_exc}")
            if rollback_errors:
                keep_backup = True
                raise RuntimeError(
                    f"Preview publish failed ({exc}) and rollback was incomplete: {'; '.join(rollback_errors)}. "
                    f"Backup preserved at: {backup}"
                ) from exc
            raise
    finally:
        if not keep_backup:
            shutil.rmtree(backup, ignore_errors=True)


@contextmanager
def presentation_snapshot(source: Path, *, allow_template: bool = False):
    if source.suffix.lower() not in ({".pptx", ".potx"} if allow_template else {".pptx"}):
        raise ValueError("Expected a .pptx presentation" + (" or .potx template" if allow_template else ""))
    CACHE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="ppt-snapshot-", dir=CACHE) as work:
        work = Path(work)
        snapshot = work / ("source" + source.suffix.lower())
        shutil.copyfile(source, snapshot)
        if snapshot.suffix == ".potx":
            converted = work / "source.pptx"
            with ZipFile(snapshot) as archive:
                package = Package(archive, ".potx", allow_template=True, unsigned=True, tolerant_slides=True)
                package.convert_to_presentation()
                package.write(converted, {TYPES: xml_bytes(package.types)})
            snapshot = converted
        yield snapshot


def export_preview(snapshot: Path, source: Path, target: Path, expected: int,
                   width: int, timeout: float = COM_TIMEOUT,
                   slides: list[int] | None = None) -> dict | None:
    target = target.absolute()
    check_preview_target(source, target)
    target = target.resolve()
    if sys.platform != "win32":
        return None
    if not 64 <= width <= 4096:
        raise ValueError("Preview width must be in 64..4096 pixels")
    with com_lock():
        check_preview_target(source, target)
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".ppt-preview-", dir=target.parent) as work:
            return render_preview(snapshot, source, target, Path(work), expected, width, timeout, slides)


def render_preview(snapshot, source, target, work, expected, width, timeout, slides=None):
    staged = work / "rendered"
    staged.mkdir()
    command = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
               "-File", str(SCRIPTS / "ppt-com.ps1")]
    environment = {**os.environ, "AGY_PPT_INPUT": str(snapshot.resolve()),
                   "AGY_PPT_PREVIEW": str(staged.resolve()), "AGY_PPT_WIDTH": str(width),
                   "AGY_PPT_COUNT": str(expected),
                   "AGY_PPT_SLIDES": ",".join(str(n) for n in slides) if slides is not None else ""}
    try:
        result = subprocess.run(command, capture_output=True, text=True, errors="replace",
                                env=environment, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        try:
            subprocess.run([*command, "-Cleanup"], capture_output=True, env=environment, timeout=8)
        except (OSError, subprocess.TimeoutExpired):
            pass
        raise TimeoutError(
            f"PowerPoint COM execution exceeded {timeout:g}s. "
            "Check whether an open desktop PowerPoint window is blocked by a modal dialog "
            "(e.g. unsaved changes prompt, font warning, or active Slide Show) and close it before retrying."
        ) from exc
    if result.returncode:
        raise RuntimeError(f"PowerPoint Open2007/export failed: {result.stderr.strip() or result.stdout.strip()}")
    report = json.loads(result.stdout.strip())
    numbered = []
    for image in staged.glob("*.png"):
        match = re.fullmatch(r"slide-(\d+)\.png", image.name, re.IGNORECASE)
        if not match:
            raise ValueError("Unexpected name in PowerPoint PNG export")
        numbered.append((int(match[1]), image))
        with Image.open(image) as png:
            if png.size != (report["widthPx"], report["heightPx"]):
                raise ValueError(f"Unexpected PowerPoint PNG dimensions for {image.name}: {png.size}")
            png.verify()
    numbered.sort(key=lambda entry: entry[0])
    expected_numbers = slides if slides is not None else list(range(1, expected + 1))
    if report["slides"] != expected or [n for n, _ in numbered] != expected_numbers:
        raise ValueError(f"Preview mismatch: OPC={expected}, COM={report['slides']}, PNG={len(numbered)}")
    if slides is None:
        build_contact_sheet([image for _, image in numbered], staged / "contact-sheet.jpg",
                            labels=[num for num, _ in numbered])
    publish_preview(staged, source, target, partial=slides is not None, expected_slides=expected)
    return {**report, "exported": len(numbered)}
