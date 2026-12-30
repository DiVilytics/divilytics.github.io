# /// script
# requires-python = ">=3.12"
# dependencies = ["opencv-python-headless", "numpy", "onnxruntime"]
# ///
"""The cards' pictures (asset/cards) from scans of the cards: the art alone,
without the text and the cost, so they serve both languages.

    uv run tools/card-images.py lama_fp32.onnx "<folder>/Captain Hook"

What's behind the cost's medallion is drawn by LaMa, on this computer: the model
(208 MB, Apache 2.0) is lama_fp32.onnx of huggingface.co/Carve/LaMa-ONNX.

The folder has the villain's English name, its scans in villain/, fate/ and extra/
(tiles, extra decks), each named after the card, in Italian or English, or as the
wiki names it. An [I2E] villain's cards without a scan take the picture of the
villain's first version, if it's there. Says which cards are missing."""
import difflib, json, re, shutil, sys, unicodedata
from pathlib import Path
import cv2, numpy as np, onnxruntime

ROOT = Path(__file__).resolve().parent.parent
W, H = 704, 1000             # a scan, brought to this size
ART = (4, 4, 700, 468)       # its art: left, top, right, bottom
COST, RADIUS = (94, 99), 58  # the cost's medallion, hanging from the top by a thread
OUT, QUALITY = (560, 373), 78


def slug(s):   # as cards.js (cardImgSrc)
    s = unicodedata.normalize('NFD', s.lower())
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r'[\u0300-\u036f\'’]', '', s)).strip('-')


def loose(s):  # to compare names: no accents, signs or first article
    s = re.sub(r"['’]", ' ', s.lower())
    return re.sub(r'^(il|lo|la|i|gli|le|l|the)-', '', slug(s))


def clean(img, alpha, cost):   # the medallion and the card's round corners, redrawn
    h = ART[3]
    img = img[:h].copy()
    corners = np.zeros((h, W), 'uint8') if alpha is None else cv2.dilate((alpha[:h] < 250).astype('uint8'), np.ones((5, 5), 'uint8'))
    if not cost:
        return cv2.inpaint(img, corners, 3, cv2.INPAINT_TELEA)
    hole = corners.copy()
    cv2.circle(hole, COST, RADIUS, 1, -1)
    cv2.rectangle(hole, (COST[0] - 5, 0), (COST[0] + 5, COST[1]), 1, -1)
    part, mask = (cv2.copyMakeBorder(x[:, :512], 0, 512 - h, 0, 0, edge) for x, edge in ((img, cv2.BORDER_REFLECT), (hole, cv2.BORDER_CONSTANT)))
    names = [i.name for i in LAMA.get_inputs()]
    rgb = part[..., ::-1].transpose(2, 0, 1)[None].astype('float32') / 255
    drawn = LAMA.run(None, {names[0]: rgb, names[1]: mask[None, None].astype('float32')})[0][0].transpose(1, 2, 0)[:h, :, ::-1]
    soft = np.maximum(cv2.GaussianBlur(hole[:, :512].astype('float32'), (0, 0), 1.2), hole[:, :512])[..., None]
    img[:, :512] = np.clip(drawn * soft + img[:, :512] * (1 - soft), 0, 255).astype('uint8')
    corners[:, :512] = 0
    return cv2.inpaint(img, corners, 3, cv2.INPAINT_TELEA)


def main(folder):
    folder = Path(folder)
    villain = folder.name
    deck = json.loads((ROOT / 'asset/data/villain-decks.json').read_text())[villain]
    names = json.loads((ROOT / 'asset/data/card-names.it.json').read_text()).get(villain, {})
    out = ROOT / 'asset/cards' / slug(villain)
    out.mkdir(parents=True, exist_ok=True)
    base = villain.replace(' [I2E]', '')
    parts = {'villain': deck['villain'], 'fate': deck['fate'], 'extra': [c for e in deck.get('extra', []) for c in e['cards']]}
    for part, cards in parts.items():
        cards = cards + [c['back'] for c in cards if c.get('back')]
        scans = {}
        for f in sorted((folder / part).glob('*')):
            if f.suffix.lower() in ('.webp', '.png', '.jpg', '.jpeg', '.avif'):
                name = re.sub(r'^[cf]-|-[0-9a-f]{6}$', '', f.stem).replace('_', ' ').replace('I2E', '')
                scans[loose(re.sub(r'\s*\(' + re.escape(base) + r'\)', '', name, flags=re.I))] = f
        left = []
        for card in cards:
            keys = [loose(n) for n in (names.get(card['name']), card['name']) if n]
            hit = next((k for k in keys if k in scans), None)
            left.append((card, keys)) if hit is None else save(card, scans.pop(hit), out)
        for card, keys in left:   # a name written a little differently, or one of a card's versions
            near = [m for k in keys for m in difflib.get_close_matches(k, scans, 1, 0.75) or [x for x in scans if x.startswith(k + '-')][:1]]
            same = ROOT / 'asset/cards' / slug(base) / f'{slug(card["name"])}.webp'
            if near:
                print(f'  {card["name"]}: {scans[near[0]].name}, check it')
                save(card, scans.pop(near[0]), out)
            elif base != villain and same.exists():
                print(f'  {card["name"]}: as the first version')
                shutil.copy(same, out / same.name)
            else:
                print(f'  {part}: no scan of {card["name"]} ({names.get(card["name"], "")})')
        for f in scans.values():
            print(f'  {part}: no card for {f.name}')
    files = list(out.glob('*.webp'))
    print(f'{villain}: {len(files)} pictures, {sum(f.stat().st_size for f in files) // 1024} KB')


def save(card, scan, out):
    img = cv2.imdecode(np.fromfile(scan, 'uint8'), cv2.IMREAD_UNCHANGED)
    if img.shape[:2] != (H, W):
        img = cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA)
    art = clean(img[..., :3], img[..., 3] if img.shape[2] == 4 else None, card.get('cost') is not None)
    x0, y0, x1, y1 = ART
    cv2.imwrite(str(out / f'{slug(card["name"])}.webp'), cv2.resize(art[y0:y1, x0:x1], OUT, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, QUALITY])


LAMA = onnxruntime.InferenceSession(sys.argv[1], providers=['CPUExecutionProvider'])
for f in sys.argv[2:]:
    main(f)
