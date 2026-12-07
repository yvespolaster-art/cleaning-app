"""Zet scan.html, kuisploeg.html, registratie.html, dashboard.html en privacy.html opnieuw als tekst in Code.gs."""
import json, os, re
map_ = os.path.dirname(os.path.abspath(__file__))
pad = os.path.join(map_, '..', 'Code.gs')
s = open(pad, encoding='utf-8').read()
for var, bestand in (('SCAN_HTML', 'scan.html'), ('OVERZICHT_HTML', 'kuisploeg.html'), ('REG_HTML', 'registratie.html'), ('DASH_HTML', 'dashboard.html'), ('PRIVACY_HTML', 'privacy.html')):
    html = open(os.path.join(map_, bestand), encoding='utf-8').read()
    s = re.sub(r'^var ' + var + r' = .*;$', lambda m: 'var ' + var + ' = ' + json.dumps(html, ensure_ascii=False) + ';', s, flags=re.M)
open(pad, 'w', encoding='utf-8').write(s)
