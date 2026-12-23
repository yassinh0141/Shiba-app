#!/usr/bin/env python3
"""iPhone-friendly zero-folder launcher for Shiba on Render/free Python hosts.

Upload only TWO files to GitHub from your phone:
  1. boot.py
  2. Shiba-App-Complete.zip

Set your host Start Command to: python3 boot.py
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import shutil
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
ZIP_PATH = ROOT / "Shiba-App-Complete.zip"
APP_DIR = ROOT / "app"
HASH_FILE = APP_DIR / ".bundle_sha256"


def safe_extract(zf: zipfile.ZipFile, dest: Path) -> None:
    dest_resolved = dest.resolve()
    for info in zf.infolist():
        target = (dest_resolved / info.filename).resolve()
        target.relative_to(dest_resolved)  # Raises ValueError on path traversal
    zf.extractall(dest_resolved)


def main() -> None:
    if not ZIP_PATH.is_file():
        print(f"ERROR: {ZIP_PATH.name} not found beside boot.py", file=sys.stderr)
        sys.exit(1)

    zip_hash = hashlib.sha256(ZIP_PATH.read_bytes()).hexdigest()
    current_hash = HASH_FILE.read_text(encoding="utf-8").strip() if HASH_FILE.is_file() else ""

    if current_hash != zip_hash or not (APP_DIR / "server.py").is_file():
        if APP_DIR.exists():
            shutil.rmtree(APP_DIR)
        APP_DIR.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(ZIP_PATH, "r") as zf:
            safe_extract(zf, APP_DIR)
        HASH_FILE.write_text(zip_hash, encoding="utf-8")

    # Keep SQLite database & media in a separate sibling folder so code updates preserve data.
    os.environ.setdefault("SHIBA_DATA_DIR", str(ROOT / "shiba_data"))
    server_script = str(APP_DIR / "server.py")
    os.execv(sys.executable, [sys.executable, server_script])


if __name__ == "__main__":
    main()