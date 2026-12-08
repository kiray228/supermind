"""Готовые PNG магазинов → JPEG (качество 92, цвет без прореживания 4:4:4), PNG удаляются.

python scripts/store-shots/to-jpeg.py store/screenshots-1.59
App Store и Google Play принимают JPEG; в репозитории он вдвое-втрое легче PNG того же вида.
"""
import sys
from pathlib import Path
from PIL import Image

total = 0
for png in sorted(Path(sys.argv[1]).rglob('*.png')):
    jpg = png.with_suffix('.jpg')
    Image.open(png).convert('RGB').save(jpg, 'JPEG', quality=92, subsampling=0, optimize=True, progressive=False)
    png.unlink()
    total += jpg.stat().st_size
print('JPEG:', round(total / 1e6, 1), 'MB')
