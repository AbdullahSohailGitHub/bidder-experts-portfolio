import re, json, html, os, sys
ROOT = sys.argv[1]
SITE = 'https://www.bidderexperts.com'
DATE = '2026-12-21'
tpl = open(os.path.join(ROOT, 'services/upwork-growth.html')).read()
styles = ''.join(x for x in re.findall(r'<style[^>]*>.*?</style>\n', tpl, re.S) if 'polish-dec-2026' not in x and 'svc-content-dec-2026' not in x)
nav = re.search(r'<nav>.*?</nav>', tpl, re.S).group(0)
nav = nav.replace('<a href="/#pricing">Pricing</a></div>', '<a href="/#pricing">Pricing</a><a href="/blog">Blog</a></div>')
scripts = tpl[tpl.index('<script>\n  var io=new IntersectionObserver'):tpl.index('</body>')]
WA = 'https://wa.me/923214900839'

EXTRA_CSS = '''<style id="content-pages-dec-2026">
  /* Blog and country pages (Dec 2026) */
  section.wrap { padding-top:52px; padding-bottom:52px; }
  @media (max-width:520px){ section.wrap { padding-top:38px; padding-bottom:38px; } }
  .prose { max-width:760px; }
  .prose h2 { font-size:clamp(22px,3.2vw,30px); margin:44px 0 14px; letter-spacing:-0.5px; }
  .prose h3 { font-family:'Syne',sans-serif; font-size:18px; color:var(--white); margin:28px 0 10px; }
  .prose p { color:#C9D6C9; font-size:16.5px; line-height:1.75; margin-bottom:16px; }
  .prose ul, .prose ol { margin:0 0 18px 22px; color:#C9D6C9; font-size:16.5px; line-height:1.7; }
  .prose li { margin-bottom:8px; }
  .prose li::marker { color:var(--lime); }
  .prose a { color:var(--lime); border-bottom:1px solid rgba(184,255,60,0.35); }
  .prose a:hover { border-bottom-color:var(--lime); }
  .prose strong { color:var(--white); }
  .prose blockquote { border-left:3px solid var(--lime); background:var(--card); border-radius:0 12px 12px 0; padding:16px 20px; margin:0 0 18px; color:var(--text); font-size:15.5px; }
  .prose .note { background:linear-gradient(160deg,rgba(184,255,60,0.06),var(--card)); border:1px solid var(--border); border-radius:16px; padding:22px 24px; margin:32px 0; }
  .prose .note p:last-child { margin-bottom:0; }
  .post-meta { display:flex; flex-wrap:wrap; gap:8px 18px; color:var(--muted); font-size:13px; margin-top:-8px; }
  .toc { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:18px 22px; margin:8px 0 8px; max-width:760px; }
  .toc b { font-family:'Syne',sans-serif; font-size:12px; letter-spacing:1.5px; text-transform:uppercase; color:var(--lime); }
  .toc ol { margin:10px 0 0 20px; color:var(--muted); font-size:14px; }
  .toc a:hover { color:var(--lime); }
  .post-list { display:grid; grid-template-columns:repeat(3,1fr); gap:20px; }
  .post-card { display:flex; flex-direction:column; gap:10px; background:var(--card); border:1px solid var(--border); border-radius:18px; padding:26px 24px; transition:transform 0.3s,border-color 0.3s,box-shadow 0.3s; }
  .post-card:hover { transform:translateY(-4px); border-color:rgba(184,255,60,0.4); box-shadow:0 16px 40px rgba(0,0,0,0.4); }
  .post-card .kicker { font-family:'Syne',sans-serif; font-size:11px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:var(--lime); }
  .post-card h3 { font-family:'Syne',sans-serif; font-size:19px; line-height:1.3; color:var(--white); }
  .post-card p { font-size:14px; color:var(--muted); flex:1; }
  .post-card .more { font-family:'Syne',sans-serif; font-size:13px; font-weight:700; color:var(--lime); }
  .facts { display:grid; grid-template-columns:repeat(3,1fr); gap:16px; margin-top:8px; }
  .fact { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:20px; }
  .fact .k { font-family:'Syne',sans-serif; font-size:11px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:var(--lime); margin-bottom:8px; }
  .fact .v { font-family:'Syne',sans-serif; font-size:20px; font-weight:700; color:var(--white); line-height:1.25; }
  .fact p { font-size:13.5px; color:var(--muted); margin-top:6px; }
  .card a.go { display:inline-block; margin-top:6px; padding:8px 0; font-family:'Syne',sans-serif; font-size:13px; font-weight:700; color:var(--lime); }
  .more-links { display:flex; flex-wrap:wrap; gap:10px; margin-top:8px; }
  .more-links a { border:1px solid var(--border); border-radius:20px; padding:8px 16px; font-size:13.5px; color:var(--text); transition:border-color .25s,color .25s; }
  .more-links a:hover { border-color:var(--lime); color:var(--lime); }
  .wrap.post { max-width:808px; }
  .card .ic svg { width:22px; height:22px; color:var(--lime); }
  @media (max-width:860px){ .post-list{grid-template-columns:1fr 1fr;} .facts{grid-template-columns:1fr 1fr;} }
  @media (max-width:560px){ .post-list{grid-template-columns:1fr;} .facts{grid-template-columns:1fr;} .prose p, .prose ul, .prose ol{font-size:16px;} }
</style>
'''

FOOTER_LINKS = ('<br><span style="font-size:12px;">Services: <a href="/services/upwork-growth">Upwork bidding</a> · <a href="/services/linkedin-outreach">LinkedIn outreach</a> · <a href="/services/web-development">Web development</a> · <a href="/services/mobile-app-development">Mobile apps</a> · <a href="/services/ai-automation">AI &amp; automation</a> · <a href="/services/blockchain-web3">Blockchain &amp; Web3</a> · <a href="/services/ui-ux-design">UI/UX design</a></span>'
                '<br><span style="font-size:12px;"><a href="/blog">Blog</a> · Clients in: <a href="/locations/usa">USA</a> · <a href="/locations/uae">UAE</a> · <a href="/locations/uk">UK</a> · <a href="/locations/canada">Canada</a> · <a href="/privacy">Privacy</a></span>')

ORG = {"@type": ["Organization", "ProfessionalService"], "@id": SITE + "/#organization", "name": "Bidder Experts", "url": SITE + "/"}
AUTHOR = {"@type": "Person", "name": "Muhammad Abdullah Sohail", "url": SITE + "/", "jobTitle": "CEO, Bidder Experts"}

def esc(t): return html.escape(t, quote=True)

def page(path, title, desc, crumbs, body, graph, og_type='website', keywords=''):
    url = SITE + path
    ld = json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=2, ensure_ascii=False).replace('</', '<\\/')
    crumb_html = ' &nbsp;/&nbsp; '.join(('<a href="%s">%s</a>' % (u, esc(n))) if u else esc(n) for n, u in crumbs)
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
{('<meta name="keywords" content="%s">' % esc(keywords)) if keywords else ''}
<meta name="author" content="Muhammad Abdullah Sohail">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#0A0E0A">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="Bidder Experts">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/og-image.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{SITE}/og-image.jpg">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=DM+Sans:ital,wght@0,300;0,400;0,500;1,300&display=swap" rel="stylesheet">
<script type="application/ld+json">
{ld}
</script>
{styles}{EXTRA_CSS}</head>
<body>
{nav}
<div class="wrap"><div class="crumb">{crumb_html}</div></div>
{body}
<footer><div class="wrap">© 2026 Bidder Experts · Lahore, Pakistan · <a href="/">Back to Home</a>{FOOTER_LINKS}</div></footer>
{scripts}</body>
</html>
'''

def crumbs_ld(crumbs):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": SITE + (u if u else crumbs[-1][2])}
        for i, (n, u, *_) in enumerate(crumbs)]}

def faq_ld(faqs):
    return {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": re.sub('<[^>]+>', '', a)}} for q, a in faqs]}

def faq_html(faqs):
    return '\n'.join('    <div class="faq-item"><h3 style="font-family:\'Syne\',sans-serif;font-size:16px;color:var(--text);margin-bottom:8px;">%s</h3><p>%s</p></div>' % (esc(q), a) for q, a in faqs)

def cta(text_title, text, wa_msg):
    return f'''<section class="wrap reveal cta-band">
  <h2>{text_title}</h2>
  <p>{text}</p>
  <div class="hero-btns" style="justify-content:center;">
    <a href="{WA}?text={wa_msg}" target="_blank" rel="noopener" class="btn-primary">Message Abdullah on WhatsApp →</a>
    <a href="/#book" class="btn-ghost">Book a free call</a>
  </div>
</section>'''

# ------------------------------------------------------------------ BLOG POSTS
from posts import POSTS
from posts_dec26 import POSTS_DEC26
POSTS = POSTS_DEC26 + POSTS
import datetime
def nice(d): return datetime.date.fromisoformat(d).strftime('%-d %B %Y')
from countries import COUNTRIES

os.makedirs(os.path.join(ROOT, 'blog'), exist_ok=True)
for p in POSTS:
    path = '/blog/' + p['slug']
    toc = ''.join('<li><a href="#%s">%s</a></li>' % (sid, esc(h)) for sid, h in p['toc'])
    body = f'''<header class="hero wrap post" style="padding-bottom:30px;">
  <span class="tag">{esc(p['kicker'])}</span>
  <h1 style="font-size:clamp(30px,5vw,52px);">{p['h1']}</h1>
  <p class="lead">{p['lead']}</p>
  <div class="post-meta"><span>By Muhammad Abdullah Sohail, CEO of Bidder Experts</span><span>Published <time datetime="{p.get('date', DATE)}">{nice(p.get('date', DATE))}</time></span><span>{p['mins']} min read</span></div>
</header>
<section class="wrap post" style="padding-top:34px;">
  <div class="toc" role="navigation" aria-label="In this guide"><b>In this guide</b><ol>{toc}</ol></div>
  <article class="prose">
{p['body']}
  </article>
  <div style="max-width:760px;margin-top:40px;">
    <div class="sec-tag">— Keep reading</div>
    <div class="more-links">{''.join('<a href="%s">%s</a>' % (u, esc(t)) for t, u in p['related'])}</div>
  </div>
</section>
{cta(p['cta'][0], p['cta'][1], p['cta'][2])}'''
    crumbs = [('Home', '/'), ('Blog', '/blog'), (p['short'], None)]
    graph = [
        {"@type": "BlogPosting", "@id": SITE + path + "#post", "headline": re.sub('<[^>]+>', '', p['h1']),
         "description": p['desc'], "url": SITE + path, "mainEntityOfPage": SITE + path,
         "datePublished": p.get('date', DATE), "dateModified": p.get('date', DATE), "inLanguage": "en", "image": SITE + "/og-image.jpg",
         "author": AUTHOR, "publisher": {"@type": "Organization", "@id": SITE + "/#organization", "name": "Bidder Experts",
         "logo": {"@type": "ImageObject", "url": SITE + "/android-chrome-512x512.png"}},
         "keywords": p['keywords']},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE + "/blog"},
            {"@type": "ListItem", "position": 3, "name": p['short'], "item": SITE + path}]}]
    if p.get('faqs'):
        graph.append(faq_ld(p['faqs']))
    out = page(path, p['title'], p['desc'], crumbs, body, graph, og_type='article', keywords=p['keywords'])
    open(os.path.join(ROOT, 'blog', p['slug'] + '.html'), 'w').write(out)

# blog index
cards = ''.join(f'''<a class="post-card" href="/blog/{p['slug']}"><span class="kicker">{esc(p['kicker'])}</span><h3>{re.sub('<[^>]+>', '', p['h1'])}</h3><p>{esc(p['desc'])}</p><span class="more">Read the guide →</span></a>''' for p in POSTS)
body = f'''<header class="hero wrap">
  <span class="tag">Blog</span>
  <h1>Guides to <span class="hl">Upwork bidding</span>, lead generation and building products.</h1>
  <p class="lead">Practical advice from the Bidder Experts team in Lahore: how freelancers and agencies win more Upwork work, how B2B teams use LinkedIn outreach, and how businesses hire a development team with less risk.</p>
</header>
<section class="wrap reveal">
  <div class="sec-tag">— Latest guides</div>
  <h2>Read the guides</h2>
  <div class="post-list">{cards}</div>
</section>
{cta('Want us to do it for you?', 'We run Upwork bidding for freelancers and agencies, and we build web, mobile and AI products. The first call is free.', 'Hi%20Abdullah!%20I%20read%20your%20blog%20and%20want%20to%20talk.')}'''
graph = [{"@type": "Blog", "@id": SITE + "/blog#blog", "name": "Bidder Experts Blog", "url": SITE + "/blog",
          "description": "Guides on Upwork bidding, Upwork lead generation, LinkedIn outreach, Upwork profile optimization and hiring a development team.",
          "publisher": {"@id": SITE + "/#organization"},
          "blogPost": [{"@type": "BlogPosting", "headline": re.sub('<[^>]+>', '', p['h1']), "url": SITE + "/blog/" + p['slug'], "datePublished": p.get('date', DATE)} for p in POSTS]},
         {"@type": "BreadcrumbList", "itemListElement": [
             {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
             {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE + "/blog"}]}]
open(os.path.join(ROOT, 'blog', 'index.html'), 'w').write(page('/blog', 'Blog: Upwork Bidding & Lead Generation Guides | Bidder Experts',
    'Practical guides from Bidder Experts on Upwork bidding, Upwork lead generation, LinkedIn outreach, profile optimization and hiring a development team.',
    [('Home', '/'), ('Blog', None)], body, graph))

# ------------------------------------------------------------------ COUNTRY PAGES
os.makedirs(os.path.join(ROOT, 'locations'), exist_ok=True)
SERVICES = [
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>', 'Web development', 'Full-stack web apps, dashboards and SaaS products.', '/services/web-development'),
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg>', 'Mobile apps', 'iOS and Android apps, built cross-platform or native.', '/services/mobile-app-development'),
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>', 'AI &amp; automation', 'AI agents, chatbots and workflow automation.', '/services/ai-automation'),
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>', 'Blockchain &amp; Web3', 'Smart contracts, dApps and token platforms.', '/services/blockchain-web3'),
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/></svg>', 'UI/UX design', 'Product design, prototypes and design systems.', '/services/ui-ux-design'),
    ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>', 'Upwork bidding', 'Managed bidding and profile work that brings leads.', '/services/upwork-growth'),
]
svc = ''.join(f'<div class="card"><div class="ic">{i}</div><h3>{t}</h3><p>{d}</p><a class="go" href="{u}">See the service →</a></div>' for i, t, d, u in SERVICES)
for c in COUNTRIES:
    path = '/locations/' + c['slug']
    facts = ''.join(f'<div class="fact"><div class="k">{k}</div><div class="v">{v}</div><p>{d}</p></div>' for k, v, d in c['facts'])
    steps = ''.join(f'<div class="step"><h4>{h}</h4><p>{d}</p></div>' for h, d in [
        ('Free call', 'Tell us what you need on a video call at a time that suits you.'),
        ('Proposal in 24 hours', 'You get the scope, plan and price in writing, usually within a day.'),
        ('Build with weekly demos', 'Work is split into milestones, and you see progress every week.'),
        ('Launch and support', 'We test, launch and stay on to fix, improve and scale.')])
    body = f'''<header class="hero wrap">
  <span class="tag">{c['tag']}</span>
  <h1>{c['h1']}</h1>
  <p class="lead">{c['lead']}</p>
  <div class="hero-btns">
    <a href="/#book" class="btn-primary">Book a free call →</a>
    <a href="/#achievements" class="btn-ghost">See our work</a>
  </div>
</header>
<section class="wrap reveal">
  <div class="sec-tag">— Working together</div>
  <h2>{c['hours_h2']}</h2>
  <p class="sec-lead">{c['hours_lead']}</p>
  <div class="facts">{facts}</div>
</section>
<section class="wrap reveal">
  <div class="sec-tag">— What we do</div>
  <h2>{c['svc_h2']}</h2>
  <p class="sec-lead">{c['svc_lead']}</p>
  <div class="grid">{svc}</div>
</section>
<section class="wrap reveal">
  <div class="sec-tag">— How it works</div>
  <h2>From first call to launch</h2>
  <div class="steps">{steps}</div>
  <div class="prose" style="margin-top:30px;">{c['extra']}</div>
</section>
<section class="wrap reveal">
  <div class="sec-tag">— FAQ</div>
  <h2>Questions from {c['people']}</h2>
  <div style="margin-top:28px;">
{faq_html(c['faqs'])}
  </div>
</section>
{cta(c['cta_h2'], 'Tell us about your project or your Upwork goals and get a written plan within 24 hours.', c['wa'])}'''
    graph = [
        {"@type": "Service", "@id": SITE + path + "#service", "name": c['service_name'], "serviceType": "Software development and Upwork growth services",
         "url": SITE + path, "description": c['desc'], "provider": ORG,
         "areaServed": {"@type": "Country", "name": c['country']}},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": c['crumb'], "item": SITE + path}]},
        faq_ld(c['faqs'])]
    out = page(path, c['title'], c['desc'], [('Home', '/'), ('Clients in ' + c['crumb'], None)], body, graph, keywords=c['keywords'])
    open(os.path.join(ROOT, 'locations', c['slug'] + '.html'), 'w').write(out)
print('done', len(POSTS), 'posts', len(COUNTRIES), 'countries')
