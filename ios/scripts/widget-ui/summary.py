"""Итог UI-теста виджетов для сводки запуска GitHub: python3 summary.py widget-ui/results.json"""
import json
import sys

r = json.load(open(sys.argv[1], encoding='utf-8'))
print('## Виджеты iPhone на симуляторе\n')
for c in r.get('checks', []):
    mark = 'PASS' if c.get('ok') else 'FAIL'
    print(f"- **{mark}** `{c['id']}` — {c.get('detail', '')}")
