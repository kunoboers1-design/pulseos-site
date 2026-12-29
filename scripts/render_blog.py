"""Genereer de blog, de RSS-feed en de artikeladressen in de openbare sitemap."""

from dataclasses import dataclass
from datetime import date, datetime, timezone
from email.utils import format_datetime
from html import escape
import json
from pathlib import Path
import re
import shutil
from string import Template
from urllib.parse import quote
import warnings
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
BLOG = ROOT / 'blog'
SITE = 'https://pulseos.eu'
DESCRIPTION = 'Step-by-step guides, practical examples and answers to common questions about PulseOS apps for iPhone, iPad and Mac.'
ICONS = {
    'PulseOS': '/pulseos-logo.png',
    'PulseVinyl': '/images/PulseVN.png', 'PulseRecipes': '/images/PulseRC.png',
    'PulseReflect': '/images/PulseRF.png', 'PulseSideQuest': '/images/PulseSQ.png',
    'PulseFX': '/images/PulseFX.png', 'PulseWiish': '/images/PulseWW.png',
    'PulseLift': '/images/PulseLF.png', 'PulseHabits': '/images/PulseHB.png',
}


# MARK: - Bronbestanden
# Comment NL: Elk bestand levert één artikel en de gegevens voor het overzicht en de feed.
@dataclass(frozen=True)
class Post:
    slug: str
    app: str
    published: date
    cover: str
    title: str
    intro: str
    body: str
    draft: bool
    seo_title: str
    description: str
    modified: date
    cover_alt: str
    reviewed_version: str

    @property
    def path(self):
        return f'/blog/{self.slug}/'

    @property
    def app_url(self):
        return '/#apps' if self.app == 'PulseOS' else f'/{self.app.lower()}/'


# MARK: - Veilige opmaak voor handleidingen
def inline(text):
    # Comment NL: Sta uitsluitend sitepaden en HTTPS toe. Bron-HTML blijft tekst.
    links = re.compile(r'\[([^\]\n]+)\]\(([^)\s]+)\)')
    result, start = [], 0
    for link in links.finditer(text):
        url = link[2]
        if not re.fullmatch(r'(?:/(?!/)|https://[a-zA-Z0-9.-]+/)[^\s\\]*', url):
            raise ValueError(f'Unsupported article link: {url}')
        result.append(escape(text[start:link.start()]))
        result.append(f'<a href="{escape(url)}">{escape(link[1])}</a>')
        start = link.end()
    return ''.join(result) + escape(text[start:])


def paragraph(block):
    if block.startswith('## '):
        return f'<h2>{escape(block[3:])}</h2>'
    if block.startswith('!['):
        image = re.fullmatch(r'!\[([^\]]+)\]\((/images/[\w-]+\.(?:jpg|jpeg|png|webp)) "([^"]+)"\)', block)
        if not image or not (ROOT / image[2][1:]).is_file():
            raise ValueError(f'Check screenshot path, alt text and caption: {block}')
        return (f'<figure><img src="{image[2]}" alt="{escape(image[1])}" loading="lazy">'
                f'<figcaption>{escape(image[3])}</figcaption></figure>')
    if block.startswith('1. '):
        steps = []
        for index, line in enumerate(block.splitlines(), 1):
            if not line.startswith(f'{index}. '):
                raise ValueError('Number each step in order, one per line')
            steps.append(f'<li>{inline(line.split(". ", 1)[1])}</li>')
        return '<ol>' + ''.join(steps) + '</ol>'
    return f'<p>{inline(block)}</p>'


def read_post(path):
    if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', path.stem):
        raise ValueError(f'{path}: use a lowercase slug with hyphens')
    source = path.read_text(encoding='utf-8').strip()
    try:
        start, metadata, content = source.split('---', 2)
        fields = dict(line.split(': ', 1) for line in metadata.strip().splitlines())
        title, intro, *blocks = re.split(r'\n\s*\n', content.strip())
        published = date.fromisoformat(fields['date'])
        modified = date.fromisoformat(fields.get('updated', fields['date']))
        app, cover = fields['app'], fields['cover']
    except (KeyError, ValueError) as error:
        raise ValueError(f'{path}: check the header, title and introduction') from error
    if start or not title.startswith('# ') or not blocks or app not in ICONS:
        raise ValueError(f'{path}: expected a known app, a title and article text')
    if not re.fullmatch(r'[a-z0-9-]+\.(?:jpg|jpeg|webp|png)', cover) or not (ROOT / 'images/blog' / cover).is_file():
        raise ValueError(f'{path}: invalid or missing cover image {cover}')

    if modified < published:
        raise ValueError(f'{path}: updated precedes publication')
    paragraphs = [paragraph(block) for block in blocks]
    status = fields.get('status', 'draft')
    if status not in ('draft', 'approved'):
        raise ValueError(f'{path}: use draft or approved')
    return Post(path.stem, app, published, f'/images/blog/{cover}', title[2:], intro, '\n    '.join(paragraphs),
                status == 'draft', fields.get('seo_title') or title[2:] + ' — PulseOS Blog',
                fields.get('description') or intro, modified, fields.get('cover_alt', ''),
                fields.get('reviewed_version', ''))


# MARK: - Gedeelde vormgeving
def render(name, **values):
    return Template((BLOG / f'{name}.html').read_text(encoding='utf-8')).substitute(values)


def post_meta(post):
    badge = '<span class="draft">Draft preview</span>' if post.draft else ''
    return f'''<div class="post-meta">
      <img src="{ICONS[post.app]}" width="24" height="24" alt="">
      <span>{post.app}</span>
      <time datetime="{post.published}">{post.published:%b %d, %Y}</time>
      {badge}
    </div>'''


def card(post, featured=False):
    return f'''<article class="story{' featured' if featured else ''}" data-app="{post.app.lower()}">
    <a href="{post.path}" aria-labelledby="{post.slug}-title">
      <div class="story-art">
        <img src="{post.cover}" alt="" width="1260" height="840" {'fetchpriority="high"' if featured else 'loading="lazy"'}>
      </div>
      <div class="story-copy">
        {post_meta(post)}
        <h2 id="{post.slug}-title">{escape(post.title)}</h2>
        <p>{escape(post.intro)}</p>
        <span class="read-link">Read article <span aria-hidden="true">→</span></span>
      </div>
    </a>
  </article>'''


def listing(posts):
    if not posts:
        return '''<header class="blog-heading"><div><h1>PulseOS Blog<span>.</span></h1>
          <p>Our first guides are in the works. Choose “Blog posts &amp; tips” below to hear when they’re ready.</p>
        </div></header>'''
    apps = sorted({post.app for post in posts})
    options = '\n      '.join(f'<option value="{app.lower()}">{app}</option>' for app in apps)
    return render('list', description=DESCRIPTION, options=options, featured=card(posts[0], True),
                  more='<h2 class="more-title">More articles</h2>' if len(posts) > 1 else '',
                  stories='\n  '.join(card(post) for post in posts[1:]))


def article(post, following):
    store = ''
    if post.app != 'PulseOS':
        product = (ROOT / post.app.lower() / 'index.html').read_text(encoding='utf-8')
        link = re.search(r'<a class="hero-button" href="(https://apps\.apple\.com/[^"]+/id\d+)"', product)
        if link:
            store = f'<a class="article-store" href="{escape(link[1])}">View on the App Store ↗</a>'
    next_link = ''
    if following != post:
        next_link = f'''<a class="next-post" href="{following.path}">
          <img src="{following.cover}" alt="" loading="lazy" width="120" height="80">
          <div><span>Read next</span><strong>{escape(following.title)}</strong></div>
          <span aria-hidden="true">→</span>
        </a>'''
    updated = (f' · Updated <time datetime="{post.modified}">{post.modified:%b %d, %Y}</time>'
               if post.modified != post.published else '')
    return render('article', title=escape(post.title), intro=escape(post.intro), cover=post.cover,
                  cover_alt=escape(post.cover_alt), updated=updated,
                  meta=post_meta(post), text=post.body, subject=quote(f'PulseOS Blog — {post.title}'),
                  app=post.app, app_url=post.app_url,
                  store=store, next_post=next_link)


# MARK: - Vindbaarheid
def article_meta(post):
    url = SITE + post.path
    publisher = {'@type': 'Organization', '@id': SITE + '/#organization', 'name': 'PulseOS',
                 'url': SITE + '/', 'logo': SITE + '/pulseos-logo.png'}
    data = {
        '@context': 'https://schema.org', '@type': 'Article', '@id': url + '#article',
        'url': url, 'mainEntityOfPage': url, 'headline': post.title, 'description': post.description,
        'author': publisher, 'publisher': publisher, 'inLanguage': 'en', 'articleSection': post.app,
        'image': SITE + post.cover, 'datePublished': post.published.isoformat(),
        'dateModified': post.modified.isoformat(),
        'about': {'name': post.app, 'url': SITE + post.app_url, '@type': 'Thing'},
    }
    # Comment NL: Ook in een kop met een sluittag mag de JSON het script niet beëindigen.
    structured = json.dumps(data, ensure_ascii=False, indent=2).replace('<', '\\u003c')
    return f'''<meta name="author" content="PulseOS">
  <meta property="article:published_time" content="{post.published}">
  <meta property="article:modified_time" content="{post.modified}">
  <meta property="article:section" content="{post.app}">
  <meta property="og:image:alt" content="{escape(post.cover_alt or post.title)}">
  <script type="application/ld+json">{structured}</script>'''


def link_guides(output, posts):
    for app in ICONS:
        if app == 'PulseOS':
            continue
        product = output / app.lower() / 'index.html'
        html = product.read_text(encoding='utf-8')
        marker = '<!-- app-guides -->'
        if html.count(marker) != 1:
            raise ValueError(f'{app}: missing or duplicate guide location')
        related = [post for post in posts if post.app == app]
        latest = re.search(r'class="fx-changelog-version">Version ([\d.]+)', html)
        for post in related:
            if post.reviewed_version and (not latest or latest[1] != post.reviewed_version):
                warnings.warn(f'Controleer {post.slug} opnieuw aan de hand van de changelog van {app}.')
        section = ''
        if related:
            items = ''.join(f'<li><a href="{p.path}"><img src="{p.cover}" alt="" width="84" height="56" '
                            f'loading="lazy">{escape(p.title)}</a></li>' for p in related)
            section = (f'<section class="app-guides" aria-labelledby="guides-title">'
                       f'<div class="fx-section-heading"><h2 id="guides-title">{app} guides</h2></div>'
                       f'<ul>{items}</ul></section>')
        product.write_text(html.replace(marker, section), encoding='utf-8')


def update_sitemap(path, approved):
    namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9'
    ET.register_namespace('', namespace)
    tree = ET.parse(path)
    root = tree.getroot()
    for entry in list(root):
        if entry.findtext('{*}loc', '').startswith(SITE + '/blog/'):
            root.remove(entry)
    dates = {SITE + '/blog/': max((p.modified for p in approved), default=None)}
    dates.update({SITE + p.path: p.modified for p in approved})
    for url, modified in dates.items():
        node = ET.SubElement(root, f'{{{namespace}}}url')
        ET.SubElement(node, f'{{{namespace}}}loc').text = url
        if modified:
            ET.SubElement(node, f'{{{namespace}}}lastmod').text = modified.isoformat()
    ET.indent(tree, space='  ')
    tree.write(path, encoding='utf-8', xml_declaration=True)


# MARK: - Publicatie
def write_feed(output, posts):
    rss = ET.Element('rss', version='2.0')
    channel = ET.SubElement(rss, 'channel')
    ET.SubElement(channel, 'title').text = 'PulseOS Blog'
    ET.SubElement(channel, 'link').text = SITE + '/blog/'
    ET.SubElement(channel, 'description').text = DESCRIPTION
    ET.SubElement(channel, 'language').text = 'en'
    for post in posts:
        item = ET.SubElement(channel, 'item')
        ET.SubElement(item, 'title').text = post.title
        ET.SubElement(item, 'category').text = post.app
        ET.SubElement(item, 'link').text = SITE + post.path
        ET.SubElement(item, 'guid').text = SITE + post.path
        ET.SubElement(item, 'description').text = post.intro
        timestamp = datetime.combine(post.published, datetime.min.time(), tzinfo=timezone.utc)
        ET.SubElement(item, 'pubDate').text = format_datetime(timestamp, usegmt=True)
    ET.ElementTree(rss).write(output / 'blog/feed.xml', encoding='utf-8', xml_declaration=True)


def build_blog(output, preview=False):
    sources = (read_post(path) for path in (BLOG / 'posts').glob('*.md'))
    posts = sorted((post for post in sources if preview or not post.draft),
                   key=lambda post: (post.published, bool(post.reviewed_version), post.slug), reverse=True)

    def page(path, title, description, cover, body, kind, metadata=''):
        target = output / path.lstrip('/') / 'index.html'
        target.parent.mkdir(parents=True, exist_ok=True)
        text = render('layout', title=escape(title), description=escape(description), url=SITE + path,
                      image=SITE + cover, body=body, kind=kind, year=date.today().year,
                      robots='<meta name="robots" content="noindex,nofollow">' if preview else '',
                      current='page' if kind == 'website' else 'location', article_meta=metadata)
        target.write_text(text, encoding='utf-8')

    covers = {post.cover.lstrip('/') for post in posts}
    for cover in covers:
        (output / cover).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / cover, output / cover)
    page('/blog/', 'PulseOS Blog – Practical iPhone, iPad & Mac App Guides', DESCRIPTION,
         posts[0].cover if posts else ICONS['PulseOS'], listing(posts), 'website')
    for index, post in enumerate(posts):
        others = posts[index+1:] + posts[:index]
        following = next((p for p in others if p.app == post.app), others[0] if others else post)
        page(post.path, post.seo_title, post.description, post.cover, article(post, following), 'article',
             article_meta(post))
    approved = [post for post in posts if not post.draft]
    link_guides(output, posts)
    write_feed(output, approved)
    update_sitemap(output / 'sitemap.xml', approved)
    return len(posts) + len(covers) + 2
