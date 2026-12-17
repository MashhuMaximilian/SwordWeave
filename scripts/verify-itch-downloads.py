#!/usr/bin/env python3
"""Compare a folder of downloaded files with the audited SwordWeave release.

Local bytes alone cannot identify the account, page or network source. Confirm
those and the labels separately. No links are opened by this script.
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REVISION = "playtest-2026-12-16"
PLAN = ROOT / "docs/publications/playtest-release.json"
STAGING = ROOT / "output/release" / REVISION


def check(directory, *, upload_names=False):
    folder = directory.resolve(strict=True)
    release = json.loads(PLAN.read_bytes())
    proof = json.loads((STAGING / "verification.json").read_bytes())
    if (release["revision"] != REVISION or proof["status"] != "verified locally"
            or proof["inputs"][str(PLAN.relative_to(ROOT))] != hashlib.sha256(PLAN.read_bytes()).hexdigest()):
        raise ValueError("Reaudit the local candidate before comparing downloads.")
    rows = release["itch"]
    if [row["slot"] for row in rows] != list(range(1, 20)):
        raise ValueError("The audited candidate must have slots 01 through 19.")
    expected = {(row["uploadName"] if upload_names else Path(row["path"]).name): row for row in rows}
    found = {p.name for p in folder.iterdir() if p.name != ".DS_Store"}
    if found != set(expected) or len(expected) != 19:
        raise ValueError(f"Check filenames. Missing {sorted(set(expected)-found)}, unexpected {sorted(found-set(expected))}")
    for name, row in expected.items():
        path = folder / name
        if not path.is_file() or path.is_symlink() or path.stat().st_size != row["bytes"]:
            raise ValueError(f"Unexpected size, file type or link at {name}")
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != row["sha256"]:
                raise ValueError(f"Content mismatch at {name}")
    label = "Staged" if folder in {(STAGING / d).resolve() for d in ("itch", "itch-upload")} else "Supplied"
    print(f"{label} folder matches all 19 audited files. This is a byte comparison only.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upload-names", action="store_true",
                        help="Check the original itch.io filenames used for updates and visitor downloads.")
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    check(args.directory, upload_names=args.upload_names)
