#!/usr/bin/env python3
"""Controleer de statische HTML en simuleer een publicatie in een tijdelijke map."""

from collections import defaultdict
from html.parser import HTMLParser
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree as ET

import render_blog as blog
from render_blog import ROOT, SITE

APPS = {app.lower(): app for app in blog.ICONS if app != 'PulseOS'}
PUBLIC_APPS = APPS.keys() - {'pulselift', 'pulsehabits'}
SEARCH = ('Googlebot', 'bingbot', 'OAI-SearchBot', 'PerplexityBot')


# MARK: - HTML zonder JavaScript
# Comment NL: Controleer de tekst zoals een crawler deze in de eerste respons krijgt.
class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.fields = defaultdict(list)
        self.links = []
        self.ids = set()
        self.current = ''
        self.feed(path.read_text(encoding='utf-8'))
        self.close()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if 'id' in values:
            assert values['id'] not in self.ids, values['id']
            self.ids.add(values['id'])
        if tag in ('title', 'h1') or (tag == 'script' and values.get('type') == 'application/ld+json'):
            self.current = tag
            self.fields[tag].append('')
        if tag == 'meta' and 'content' in values:
            self.fields[values.get('property') or values.get('name')].append(values['content'])
        if tag == 'link' and values.get('rel') == 'canonical':
            self.fields['canonical'].append(values['href'])
        if tag == 'a' and 'href' in values:
            self.links.append(values['href'])

    def handle_data(self, data):
        if self.current:
            self.fields[self.current][-1] += data

    def handle_endtag(self, tag):
        if self.current == tag:
            self.current = ''

    def one(self, key):
        values = self.fields[key]
        assert len(values) == 1 and values[0].strip(), (key, values)
        return values[0].strip()


# MARK: - Producten, blog en indexering
def check(output, preview):
    robots = RobotFileParser()
    robots.parse((output / 'robots.txt').read_text().splitlines())
    assert robots.site_maps() == [SITE + '/sitemap.xml']
    for bot in ('GPTBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'ClaudeBot'):
        assert not robots.can_fetch(bot, SITE + '/pulsefx/'), bot
    entries = ET.parse(output / 'sitemap.xml').findall('{*}url')
    sitemap = {item.findtext('{*}loc'): item.findtext('{*}lastmod') for item in entries}
    assert len(sitemap) == len(entries)
    posts = [blog.read_post(p) for p in (blog.BLOG / 'posts').glob('*.md')]
    visible = [p for p in posts if preview or not p.draft]
    feed = ET.parse(output / 'blog/feed.xml').findall('channel/item/link')
    assert sorted(node.text for node in feed) == sorted(SITE + post.path for post in posts if not post.draft)
    pages = {}
    for path in output.rglob('index.html'):
        url = SITE + '/' + path.parent.relative_to(output).as_posix().strip('.')
        pages[url.rstrip('/') + '/'] = Page(path)
    assert SITE + '/blog/' in sitemap and SITE + '/pulsehabits/' not in sitemap
    assert 'noindex' in pages[SITE + '/pulsehabits/'].one('robots')
    assert ('noindex' in ''.join(pages[SITE + '/blog/'].fields['robots'])) == preview
    assert {url for url in sitemap if '/blog/' in url} == {
        SITE + '/blog/', *(SITE + p.path for p in posts if not p.draft)}
    for url in sitemap:
        page = pages[url]
        assert all(robots.can_fetch(bot, url) for bot in SEARCH), url
        assert page.one('canonical') == url
        if not (preview and '/blog/' in url):
            assert 'noindex' not in ''.join(page.fields['robots']), url
    titles, descriptions = set(), set()
    for url, page in pages.items():
        if url not in sitemap and '/blog/' not in url and url not in (SITE + '/pulsehabits/', SITE + '/pulseosdashboard/'):
            continue
        assert page.one('canonical') == page.one('og:url') == url
        assert page.one('title') not in titles, url
        assert page.one('description') not in descriptions, url
        titles.add(page.one('title'))
        descriptions.add(page.one('description'))
        page.one('h1')
        if urlsplit(url).path.startswith(('/pulse', '/blog/')):
            assert page.one('og:type') == ('article' if '/blog/' in url and url != SITE + '/blog/' else 'website')
            assert page.one('title') == page.one('og:title'), url
            assert page.one('description') == page.one('og:description'), url
            image = page.one('og:image')
            assert image.startswith(SITE + '/') and (output / image[len(SITE)+1:]).is_file(), image
        for link in page.links:
            target = urlsplit(link)
            if link.startswith(('#', '/')) and target.fragment:
                dest = SITE + target.path if target.path else url
                assert target.fragment in pages[dest].ids, (url, link)
    for slug, app in APPS.items():
        url = SITE + '/' + slug + '/'
        page = pages[url]
        assert 'faq' in page.ids and '#faq' in page.links
        assert app in page.one('title') and app in page.one('h1')
        assert {a for a in page.links if a.startswith('/blog/') and a != '/blog/'} == {
            post.path for post in visible if post.app == app}
        if slug not in PUBLIC_APPS:
            assert not page.fields['script']
            continue
        assert url in sitemap
        data = json.loads(page.one('script'))
        assert data['@type'] == 'SoftwareApplication' and data['name'] == app
        assert data['url'] == url and data['description'] == page.one('description')
        assert data['downloadUrl'] in page.links and data['downloadUrl'].startswith('https://apps.apple.com/')
        assert data['image'] == page.one('og:image')
    for post in posts:
        url = SITE + post.path
        if post.draft:
            assert url not in sitemap
        else:
            assert sitemap[url] == post.modified.isoformat()
        if post not in visible:
            assert url not in pages
            continue
        page = pages[url]
        assert ('noindex' in ''.join(page.fields['robots'])) == preview
        assert post.app_url in page.links and page.one('og:type') == 'article'
        data = json.loads(page.one('script'))
        assert data['@type'] == 'Article' and data['mainEntityOfPage'] == url
        assert data['headline'] == page.one('h1') == post.title
        assert data['author']['name'] == page.one('author') == 'PulseOS'
        assert data['datePublished'] == post.published.isoformat()
        assert data['dateModified'] == post.modified.isoformat()
        assert data['image'] == page.one('og:image') and data['description'] == page.one('description')
    print(f'PASS {output.name}: {len(sitemap)} sitemap URLs, {len(visible)} articles, metadata, bot rules and links.')


# MARK: - Simulatie zonder concepten te wijzigen
def check_release():
    with TemporaryDirectory() as folder:
        workspace = Path(folder)
        output = workspace / 'simulation'
        source = workspace / 'blog'
        shutil.copytree(blog.BLOG, source)
        # Comment NL: Begin bij de bronpagina's. Andere lokale builds blijven buiten de simulatie.
        files = ['robots.txt', 'sitemap.xml', 'pulseosdashboard/app-icon.png']
        files += [icon.lstrip('/') for icon in blog.ICONS.values()]
        files += [Path(slug) / 'index.html' for slug in ('', 'about', 'support', 'privacy', 'pulseosdashboard', *APPS)]
        for name in files:
            (output / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, output / name)
        for slug in ('import-discogs-collection-iphone', 'calculate-forex-position-size-iphone',
                     'make-a-birthday-wishlist-iphone'):
            path = source / 'posts' / (slug + '.md')
            path.write_text(path.read_text().replace('status: draft', 'status: approved'))
        with patch.object(blog, 'BLOG', source):
            blog.build_blog(output)
            check(output, False)


if __name__ == '__main__':
    check(ROOT / 'dist', False)
    check(ROOT / '.preview', True)
    check_release()
