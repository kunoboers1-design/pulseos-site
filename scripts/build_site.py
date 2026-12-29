#!/usr/bin/env python3
"""Maak lokaal een statische productie-uitvoer zonder bronexports of ontwikkelbestanden."""

import argparse
from pathlib import Path
import re
import shutil

from render_blog import build_blog

ROOT = Path(__file__).resolve().parents[1]
PAGES = ("pulseosdashboard", "about", "privacy", "support", "updates", "pulsefx", "pulsehabits", "pulselift",
         "pulserecipes", "pulsereflect", "pulsesidequest", "pulsevinyl", "pulsewiish")
ASSETS = {".html", ".css", ".js", ".mjs", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff", ".woff2"}


# MARK: - Statische productie-uitvoer
def build(preview=False):
    dest = ROOT / (".preview" if preview else "dist")
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir()
    # Comment NL: Genummerde synchronisatiekopieën zouden dezelfde pagina op een extra URL zetten.
    def public_file(path):
        return path.is_file() and path.suffix in ASSETS and not re.fullmatch(r'index [0-9]+\.html', path.name)

    paths = [path for path in ROOT.iterdir() if public_file(path)]
    paths += [ROOT / "robots.txt", ROOT / "sitemap.xml", ROOT / "data/prices.json", ROOT / "_headers"]
    for directory in (*PAGES, "images"):
        paths += [path for path in (ROOT / directory).rglob("*")
                  if public_file(path) and ROOT / 'images/blog' not in path.parents]
    for path in paths:
        target = dest / path.relative_to(ROOT)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
    blog_files = build_blog(dest, preview)
    print(f"Built {len(paths) + blog_files} static files in {dest}")
    print("Cloudflare Pages Functions remain in functions/ and are handled by the existing hosting pipeline.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--preview', action='store_true', help='Include drafts in .preview only')
    build(parser.parse_args().preview)
