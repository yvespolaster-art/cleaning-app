"""Maakt google-apps-script/Code.gs: de serverlogica (logica.gs) met alle pagina's erin als tekst.

Na een wijziging in deze map: python3 google-apps-script/bron/insluiten.py
"""
import json, os, re
map_ = os.path.dirname(os.path.abspath(__file__))
s = open(os.path.join(map_, 'logica.gs'), encoding='utf-8').read()
for var, bestand in (('SCAN_HTML', 'scan.html'), ('OVERZICHT_HTML', 'kuisploeg.html'), ('REG_HTML', 'registratie.html'),
                     ('DASH_HTML', 'dashboard.html'), ('SA_HTML', 'superadmin.html'), ('PRIVACY_HTML', 'privacy.html')):
    html = open(os.path.join(map_, bestand), encoding='utf-8').read()
    s, n = re.subn(r'^var ' + var + r' = .*;$', lambda m: 'var ' + var + ' = ' + json.dumps(html, ensure_ascii=False) + ';', s, flags=re.M)
    assert n == 1, var
open(os.path.join(map_, '..', 'Code.gs'), 'w', encoding='utf-8').write(s)
print('Code.gs bijgewerkt')
