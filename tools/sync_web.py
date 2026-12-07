"""Copy the web app (web/) into the Android assets, making it work offline:
d3 and the Arabic fonts are served from the app itself instead of the internet."""
import pathlib, re, shutil
from family import FAM, APP_NAME, inject
root = pathlib.Path(__file__).resolve().parent.parent
src, dst = root / 'web', root / 'android/app/src/main/assets/www'
dst.mkdir(parents=True, exist_ok=True)
html = inject((src / 'index.html').read_text(encoding='utf-8'))
html = html.replace('https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js', 'd3.min.js')
html = re.sub(r'<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*', '', html)
html = html.replace('</head>', '<link rel="stylesheet" href="fonts/fonts.css">\n</head>', 1) if '</head>' in html else html.replace('<style>', '<link rel="stylesheet" href="fonts/fonts.css">\n<style>', 1)
(dst / 'index.html').write_text(html, encoding='utf-8')
shutil.copy(src / 'data.json', dst / 'data.json')
res = root / 'android/app/src/main/res/values/strings.xml'
res.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">' + APP_NAME + '</string>\n</resources>\n', encoding='utf-8')
print('synced', len(html), 'bytes')
