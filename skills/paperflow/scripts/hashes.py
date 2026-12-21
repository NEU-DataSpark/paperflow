#!/usr/bin/env python3
"""Hash helpers for paperflow studies (Python 3.11 or later, standard library only).

    hashes.py sha256 FILE [FILE...]       print "<sha256>  <file>" for each file
    hashes.py manifest DATASET_DIR        write DATASET_DIR/manifest.json from raw/ and derived/, print dir_sha256

paperflow itself never writes hashes into records; this script only does the arithmetic.
"""

import hashlib
import json
import sys
from pathlib import Path

SUBDIRS = ("raw", "derived")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(dataset: Path) -> str:
    files = []
    for sub in SUBDIRS:
        base = dataset / sub
        if base.is_dir():
            files += [p for p in base.rglob("*") if p.is_file()]
    entries = sorted(({"path": p.relative_to(dataset).as_posix(), "sha256": sha256_file(p), "bytes": p.stat().st_size} for p in files), key=lambda e: e["path"])
    joined = "".join(f"{e['path']}\0{e['sha256']}\n" for e in entries)
    dir_sha256 = hashlib.sha256(joined.encode("utf-8")).hexdigest()
    document = {"schema_version": "1.0", "files": entries, "dir_sha256": dir_sha256}
    (dataset / "manifest.json").write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
    return dir_sha256


def main(argv: list[str]) -> int:
    if len(argv) >= 3 and argv[1] == "sha256":
        for name in argv[2:]:
            print(f"{sha256_file(Path(name))}  {name}")
        return 0
    if len(argv) == 3 and argv[1] == "manifest":
        print(manifest(Path(argv[2])))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
