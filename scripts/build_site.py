#!/usr/bin/env python3
"""Maak lokaal een statische productie-uitvoer zonder bronexports of ontwikkelbestanden."""

import argparse
import base64
import filecmp
import hashlib
import os
from pathlib import Path
import re
import shutil
import tempfile

from render_blog import build_blog

ROOT = Path(__file__).resolve().parents[1]
PAGES = ("pulseosdashboard", "about", "privacy", "support", "updates", "pulsefx", "pulsehabits", "pulselift",
         "pulserecipes", "pulsereflect", "pulsesidequest", "pulsevinyl", "pulsewiish")
ASSETS = {".html", ".css", ".js", ".mjs", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff", ".woff2"}


# MARK: - Toestemming voor webstatistieken
def configure_analytics(dest, preview):
    # Comment NL: Alleen het openbare site-ID uit het Web Analytics-fragment mag in de HTML.
    # Ook een gewone build zonder configuratie moet zonder externe meetdienst werken.
    token = '' if preview else os.getenv('PULSEOS_PUBLIC_ANALYTICS_ID', '').strip()
    if token and not re.fullmatch(r'[a-f0-9]{32}', token):
        raise ValueError('Expected the 32-character public Cloudflare Web Analytics site ID')
    loader = '<script defer src="/privacy-settings.js"'
    for path in dest.rglob('*.html'):
        html = path.read_text()
        public = loader in html and path != dest / 'privacy/index.html'
        if token and public:
            html = html.replace(loader, f'{loader} data-site-id="{token}"')
        if path != dest / 'pulsefx/icloud/index.html':
            # Comment NL: Zonder middleware mogen alleen eigen bestanden en de bekende
            # ingebouwde scripts laden. JSON-LD blijft ongewijzigd voor zoekmachines.
            hashes = [base64.b64encode(hashlib.sha256(code.encode()).digest()).decode()
                      for code in re.findall(r'<script>(.*?)</script>', html, re.S)]
            policy = "script-src 'self'" + ''.join(f" 'sha256-{digest}'" for digest in hashes)
            html = html.replace('<script>', '<script data-pulseos-inline>')
            if '<head>' not in html:
                raise ValueError(f'Missing head in {path}')
            html = html.replace('<head>', f'<head>\n  <meta http-equiv="Content-Security-Policy" data-pulseos-guard content="{policy}">', 1)
        path.write_text(html)


# MARK: - Statische productie-uitvoer
def generate(dest, preview):
    # Comment NL: Sluit genummerde synchronisatiekopieën ook uit voor afbeeldingen en scripts.
    def public_file(path):
        return path.is_file() and path.suffix in ASSETS and not re.search(r' [0-9]+$', path.stem)

    paths = [path for path in ROOT.iterdir() if public_file(path)]
    paths += [ROOT / "robots.txt", ROOT / "sitemap.xml", ROOT / "data/prices.json", ROOT / "_headers"]
    paths += [p for p in (ROOT / 'fonts').iterdir() if (public_file(p) and p.suffix in {'.woff2', '.css'}) or p.name.endswith('-OFL.txt')]
    for directory in (*PAGES, "images"):
        paths += [path for path in (ROOT / directory).rglob("*")
                  if public_file(path) and ROOT / 'images/blog' not in path.parents]
    for path in paths:
        target = dest / path.relative_to(ROOT)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
    build_blog(dest, preview)
    configure_analytics(dest, preview)


def build(preview=False):
    # Comment NL: Bouw eerst buiten de gesynchroniseerde projectmap. Laat gelijke bestanden
    # staan en verwijder verouderde uitvoer, ook bij het intrekken van een blogartikel.
    dest = ROOT / (".preview" if preview else "dist")
    if dest.is_symlink():
        raise ValueError(f'Unexpected symlink at {dest}')
    with tempfile.TemporaryDirectory(prefix='pulseos-build-') as folder:
        stage = Path(folder)
        generate(stage, preview)
        files = {path.relative_to(stage) for path in stage.rglob('*') if path.is_file()}
        for path in sorted(dest.rglob('*'), reverse=True):
            if path.is_symlink():
                path.unlink()
            elif path.is_dir():
                if not any(path.iterdir()):
                    path.rmdir()
            elif path.relative_to(dest) not in files:
                path.unlink()
        for relative in files:
            target = dest / relative
            if not target.exists() or not filecmp.cmp(stage / relative, target, shallow=False):
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(stage / relative, target)
    print(f"Built {len(files)} static files in {dest}")
    print("Cloudflare Pages Functions remain in functions/ and are handled by the existing hosting pipeline.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--preview', action='store_true', help='Include drafts in .preview only')
    build(parser.parse_args().preview)
