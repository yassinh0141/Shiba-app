#!/usr/bin/env python3
"""Launch the Shiba bundle with the companion brand/ artwork on Render."""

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


def apply_branding() -> None:
    """Use theme-aware artwork in Shiba and the light logo for installation."""
    public = APP_DIR / "public"
    for icon in (ROOT / "brand").glob("chiba-*.png"):
        shutil.copyfile(icon, public / "img" / icon.name)

    # Read original files so repeated starts never accumulate edits.
    changes = {
        "index.html": [
            ('rel="apple-touch-icon" href="/img/icon-192.png"', 'rel="apple-touch-icon" href="/img/chiba-180.png"'),
            ('rel="icon" href="/img/icon-192.png"', 'rel="icon" href="/img/chiba-48.png"'),
        ],
        "manifest.json": [
            ("#1C1510", "#FFF7E7"),
            ("/img/icon-", "/img/chiba-"),
        ],
        "app.js": [
            ("/img/icon-192.png", "/img/chiba-192.png"),
            ("src=\"/shiba.jpeg\"", "src=\"/img/chiba-'+(document.documentElement.classList.contains('night')?'dark-':'')+'192.png\""),
            ("document.documentElement.classList.toggle('night',Boolean(night))", "document.documentElement.classList.toggle('night',Boolean(night))\n const iconBase = night ? '/img/chiba-dark-' : '/img/chiba-'\n document.querySelectorAll('.shiba-logo img').forEach(img => img.src = iconBase + '192.png')\n const favicon = document.querySelector('link[rel=\"icon\"]')\n if (favicon) favicon.href = iconBase + '48.png'"),
            ('<img class="brand-dark" src="/img/logo-dark.png" alt="" width="46" height="46">', ''),
        ],
        "style.css": [
            (".night .brand .shiba-logo{display:none!important}", ""),
            (".shiba-logo img{position:absolute;width:124%;height:124%;left:-12%;top:-12%;max-width:none}",
             ".shiba-logo img{display:block;width:100%;height:100%}"),
        ],
        "sw.js": [
            ("shiba-pwa-v4", "shiba-pwa-v6-chiba"),
            ("/img/icon-", "/img/chiba-"),
            ("'/img/logo-dark.png'", "'/img/chiba-48.png', '/img/chiba-180.png', '/img/chiba-dark-48.png', '/img/chiba-dark-192.png'"),
        ],
    }
    with zipfile.ZipFile(ZIP_PATH) as bundle:
        for name, replacements in changes.items():
            source = bundle.read("public/" + name).decode("utf-8")
            for old, new in replacements:
                source = source.replace(old, new)
            (public / name).write_text(source, encoding="utf-8")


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

    apply_branding()

    # Keep SQLite database & media in a separate sibling folder so code updates preserve data.
    os.environ.setdefault("SHIBA_DATA_DIR", str(ROOT / "shiba_data"))
    server_script = str(APP_DIR / "server.py")
    os.execv(sys.executable, [sys.executable, server_script])


if __name__ == "__main__":
    main()
