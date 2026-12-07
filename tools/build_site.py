"""Build the iPhone (and any browser) version of the app into site/.

It is the same page as the Android app, served from the web: d3 and the fonts come with it,
it can be added to the iPhone home screen as an icon, and a service worker keeps it working
without internet. Family data still comes live from the sheet's publish link."""
import hashlib, pathlib, re, shutil, json
from family import FAM, APP_NAME, inject

root = pathlib.Path(__file__).resolve().parent.parent
src, assets, extra = root / 'web', root / 'android/app/src/main/assets/www', root / 'site-src'
out = root / 'site'
if out.exists():
    shutil.rmtree(out)
out.mkdir()

body = inject((src / 'index.html').read_text(encoding='utf-8'))
body = body.replace('https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js', 'd3.min.js')
body = re.sub(r'<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*', '', body)
body = re.sub(r'<meta name="claude:[^>]*>\s*', '', body)
title = re.search(r'<title>(.*?)</title>', body).group(1)
body = re.sub(r'<title>.*?</title>\s*', '', body, count=1)

head = f'''<!doctype html>
<html lang="ar" dir="rtl"><head>
<meta charset="utf-8">
<title>{title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#168F99">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="{FAM['family']}">
<meta name="robots" content="noindex,nofollow">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<link rel="manifest" href="manifest.json">
<link rel="stylesheet" href="fonts/fonts.css">
</head><body>
'''
sw = '''
<script>
if('serviceWorker' in navigator){ addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{})); }
</script>
</body></html>
'''
html = head + body + sw
(out / 'index.html').write_text(html, encoding='utf-8')

shutil.copy(src / 'data.json', out / 'data.json')
shutil.copy(assets / 'd3.min.js', out / 'd3.min.js')
shutil.copytree(assets / 'fonts', out / 'fonts')
for f in ('icon-180.png', 'icon-192.png', 'icon-512.png'):
    shutil.copy(extra / f, out / f)
(out / '.nojekyll').write_text('')

(out / 'manifest.json').write_text(json.dumps({
    'name': APP_NAME, 'short_name': FAM['family'], 'lang': 'ar', 'dir': 'rtl',
    'start_url': './', 'scope': './', 'display': 'standalone',
    'background_color': '#168F99', 'theme_color': '#168F99',
    'icons': [{'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
              {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any maskable'}],
}, ensure_ascii=False, indent=1), encoding='utf-8')

files = sorted(str(p.relative_to(out)) for p in out.rglob('*') if p.is_file() and p.name not in ('.nojekyll', 'sw.js'))
ver = hashlib.sha1(b''.join((out / f).read_bytes() for f in files)).hexdigest()[:10]
(out / 'sw.js').write_text(f'''// Keeps the app working offline. Same-origin files: cached, refreshed in the background.
// The sheet's publish link (data updates) is never cached here; the page keeps its own copy.
const CACHE='tree-{ver}', FILES={json.dumps(['./'] + files, ensure_ascii=False)};
self.addEventListener('install',e=>{{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())); }});
self.addEventListener('activate',e=>{{ e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())); }});
self.addEventListener('fetch',e=>{{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin) return;
  e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{{ignoreSearch:true}}).then(hit=>{{
    const net=fetch(e.request).then(r=>{{ if(r.ok) c.put(e.request,r.clone()); return r; }}).catch(()=>hit);
    return hit||net;
  }})));
}});
''', encoding='utf-8')
print('site built:', len(files) + 1, 'files, version', ver)
