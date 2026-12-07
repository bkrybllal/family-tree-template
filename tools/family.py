"""Reads family.json (the one file a family edits) and puts it into the app page."""
import json, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
FAM = json.loads((root / 'family.json').read_text(encoding='utf-8'))
FAM.setdefault('root_id', 'P0001')
FAM['family'] = FAM.get('family', '').strip() or 'العائلة'
APP_NAME = 'شجرة ' + FAM['family']

def inject(html):
    """Replace the default settings in index.html with the family's own."""
    js = json.dumps(FAM, ensure_ascii=False)
    html = re.sub(r'/\*FAMILY\*/.*?/\*END\*/', lambda m: '/*FAMILY*/const FAM=' + js + ';/*END*/', html, count=1, flags=re.S)
    return re.sub(r'<title>.*?</title>', '<title>' + APP_NAME + '</title>', html, count=1)
