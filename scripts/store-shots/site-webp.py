"""PNG-снимки для сайта (frame.mjs → <site>/<lang>/iphone-N.png) → WebP в img/ репозитория supermind-site.

python scripts/store-shots/site-webp.py <site-png-dir> <supermind-site>/img
  ru → img/iphone-N.webp, en → img/en/iphone-N.webp, kk → img/kk/iphone-N.webp
"""
import sys
from pathlib import Path
from PIL import Image

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
for lang_dir in sorted(p for p in src.iterdir() if p.is_dir()):
    out = dst if lang_dir.name == 'ru' else dst / lang_dir.name
    out.mkdir(parents=True, exist_ok=True)
    for png in sorted(lang_dir.glob('iphone-*.png')):
        target = out / (png.stem + '.webp')
        Image.open(png).convert('RGB').save(target, 'WEBP', quality=86, method=6)
        print(target, target.stat().st_size // 1024, 'KB')
