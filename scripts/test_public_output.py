#!/usr/bin/env python3
"""Controleer dat de lokale productie-uitvoer alleen publieke prijsgegevens bevat."""

from html.parser import HTMLParser
from pathlib import Path
import re
import subprocess
import sys
from render_blog import read_post
from urllib.parse import unquote, urlparse
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


# MARK: - Publieke outputcontrole
# Comment NL: Controleert lokale verwijzingen en bewaakt de bestaande App Store-links.
class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        self.urls.extend(value for key, value in attrs if key in {"src", "href"} and value)


def links(text):
    parser = Links()
    parser.feed(text)
    return parser.urls


def main():
    preview = '--preview' in sys.argv
    output = ROOT / (".preview" if preview else "dist")
    assert output.is_dir(), "Run scripts/build_site.py first"
    files = [path for path in output.rglob("*") if path.is_file()]
    assert not [path for path in files if re.search(r' [0-9]+$', path.stem)], 'Numbered duplicates in output'
    assert not any(path.suffix.lower() == ".csv" for path in files)
    assert not any((output / name).exists() for name in ("scripts", "tests", "PRICING.md", "CLAIMS_REVIEW.md", ".git"))
    assert [path.relative_to(output).as_posix() for path in files if path.suffix == ".json"] == ["data/prices.json"]
    # MARK: - Blogoverzicht, feed en sitemap
    sources = [read_post(path) for path in (ROOT / "blog/posts").glob("*.md")]
    posts = {post.path for post in sources if preview or not post.draft}
    approved = {post.path for post in sources if not post.draft}
    assert not (output / "blog/posts").exists()
    assert {f"/blog/{path.parent.name}/" for path in (output / 'blog').glob('*/index.html')} == posts
    assert {path.name for path in (output / 'images/blog').glob('*')} == {
        Path(post.cover).name for post in sources if post.path in posts}
    overview = links((output / "blog/index.html").read_text())
    feed = ET.parse(output / "blog/feed.xml").findall("channel/item/link")
    sitemap = ET.parse(output / "sitemap.xml").findall(".//{*}loc")
    assert all(overview.count(path) == 1 and (output / path[1:] / "index.html").is_file() for path in posts)
    assert {node.text for node in feed} == {"https://pulseos.eu" + path for path in approved}
    assert {"https://pulseos.eu" + path for path in approved | {"/blog/"}} == {
        node.text for node in sitemap if '/blog/' in node.text}
    for path in files:
        if path.suffix in {".html", ".js", ".mjs", ".json"}:
            assert 'BREVO_' not in path.read_text(), path
            assert preview or 'Draft preview' not in path.read_text(), path
            assert not re.search(r"proceeds|lauch offer|lifetime offer|best value|save ~35%|save 71%", path.read_text(), re.I), path
        if path.suffix == ".html":
            html = path.read_text()
            assert 'fonts.googleapis.com' not in html and 'fonts.gstatic.com' not in html, path
            assert 'static.cloudflareinsights.com' not in html, path
            if path != output / 'pulsefx/icloud/index.html':
                assert html.count('data-pulseos-guard') == 1 and '<script>' not in html, path
                assert html.count('data-pulseos-inline') == html.count("'sha256-"), path
            public = '<footer class="site-footer">' in html
            assert html.count('src="/privacy-settings.js"') == int(public), path
            if public:
                assert 'data-privacy-open' in html and 'href="/privacy-settings.css"' in html, path
            if preview or not public or path == output / 'privacy/index.html':
                assert 'data-site-id=' not in html, path
            for url in links(html):
                if url.startswith("/") and not url.startswith("//"):
                    # Comment NL: Deze route wordt uitsluitend door de servermiddleware gerenderd.
                    if url == "/pulsefx/access/logout":
                        assert (ROOT / "functions/_middleware.js").is_file()
                        continue
                    local = output / unquote(urlparse(url).path).lstrip("/")
                    assert local.exists(), f"Broken asset/link: {path}: {url}"
    for app in ("pulsefx", "pulsevinyl", "pulserecipes", "pulsereflect", "pulsewiish"):
        relative = f"{app}/index.html"
        previous = subprocess.check_output(["git", "show", f"HEAD:{relative}"], cwd=ROOT, text=True)
        current = (ROOT / relative).read_text()
        appstore = lambda text: [url for url in links(text) if url.startswith("https://apps.apple.com/")]
        assert appstore(previous) == appstore(current), f"Changed App Store links: {app}"
    print(f"PASS: {len(files)} public files; all local references resolve; no raw exports, private fields or excluded offer; App Store links unchanged.")


if __name__ == "__main__":
    main()
