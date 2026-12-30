# /// script
# requires-python = ">=3.12"
# dependencies = ["opencv-python-headless", "numpy"]
# ///
"""The cards' pictures (asset/cards) from scans of the cards: the art alone,
without the text and the cost's number, so they serve both languages.

    uv run tools/card-images.py "<folder>/Captain Hook"

The folder has the villain's English name, its scans in villain/ and fate/, each
named after the card, in Italian or English. Says which cards are missing."""
import difflib, json, re, sys, unicodedata
from pathlib import Path
import cv2, numpy as np

ROOT = Path(__file__).resolve().parent.parent
W, H = 704, 1000             # a scan, brought to this size
ART = (4, 4, 700, 468)       # its art: left, top, right, bottom
COST, INNER = (94, 99), 33   # the cost's medallion: center, radius inside its frame
OUT, QUALITY = (560, 373), 78


def slug(s):   # as cards.js (cardImgSrc)
    s = unicodedata.normalize('NFD', s.lower())
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r'[\u0300-\u036f\'’]', '', s)).strip('-')


def loose(s):  # to compare names: no accents, signs or first article
    s = re.sub(r"['’]", ' ', s.lower())
    return re.sub(r'^(il|lo|la|i|gli|le|l|the)-', '', slug(s))


def without_number(art):
    yy, xx = np.mgrid[:art.shape[0], :art.shape[1]]
    inside = np.hypot(xx - COST[0], yy - COST[1]) < INNER
    colors = art[inside].astype(int)
    base = np.median(colors, axis=0)
    base = np.median(colors[np.abs(colors - base).max(1) < 40], axis=0)   # the medallion's own color
    number = ((np.abs(art.astype(int) - base).max(2) > 22) & inside & (np.hypot(xx - COST[0], yy - COST[1]) < INNER - 2)).astype('uint8')
    number = cv2.dilate(number, np.ones((7, 7), 'uint8')) * inside.astype('uint8')
    out = cv2.inpaint(art, number, 5, cv2.INPAINT_TELEA)
    grain = np.random.default_rng(1).normal(0, art[inside & (number == 0)].std(0).mean() * 0.6, (*art.shape[:2], 1))
    return np.where(number[..., None] > 0, np.clip(out + grain, 0, 255), art).astype('uint8')


def main(folder):
    folder = Path(folder)
    villain = folder.name
    deck = json.loads((ROOT / 'asset/data/villain-decks.json').read_text())[villain]
    names = json.loads((ROOT / 'asset/data/card-names.it.json').read_text()).get(villain, {})
    out = ROOT / 'asset/cards' / slug(villain)
    out.mkdir(parents=True, exist_ok=True)
    size = done = 0
    for part in ('villain', 'fate'):
        scans = {loose(re.sub(r'^[cf]-|-[0-9a-f]{6}$', '', f.stem)): f for f in sorted((folder / part).glob('*')) if f.suffix.lower() in ('.webp', '.png', '.jpg', '.jpeg')}
        left = []
        for card in deck[part]:
            keys = [loose(n) for n in (names.get(card['name']), card['name']) if n]
            hit = next((k for k in keys if k in scans), None)
            left.append((card, keys)) if hit is None else save(card, scans.pop(hit), out)
        for card, keys in left:   # a name written a little differently
            near = [m for k in keys for m in difflib.get_close_matches(k, scans, 1, 0.75)]
            if near:
                print(f'  {card["name"]}: {scans[near[0]].name}, check it')
                save(card, scans.pop(near[0]), out)
            else:
                print(f'  {part}: no scan of {card["name"]} ({names.get(card["name"], "")})')
        for f in scans.values():
            print(f'  {part}: no card for {f.name}')
    files = list(out.glob('*.webp'))
    print(f'{villain}: {len(files)} pictures, {sum(f.stat().st_size for f in files) // 1024} KB')


def save(card, scan, out):
    img = cv2.imdecode(np.fromfile(scan, 'uint8'), cv2.IMREAD_COLOR)
    if img.shape[:2] != (H, W):
        img = cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA)
    if card.get('cost') is not None:
        img = without_number(img)
    x0, y0, x1, y1 = ART
    cv2.imwrite(str(out / f'{slug(card["name"])}.webp'), cv2.resize(img[y0:y1, x0:x1], OUT, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, QUALITY])


for f in sys.argv[1:]:
    main(f)
