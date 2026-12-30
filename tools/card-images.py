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
wiki names it. Says which cards are missing.
The [I2E] villains need none: their art is the first version's (cards.js)."""
import difflib, json, re, sys, unicodedata
from pathlib import Path
import cv2, numpy as np, onnxruntime

ROOT = Path(__file__).resolve().parent.parent
H = 1000                     # a scan, brought to this height
RADIUS = 60                  # the cost's medallion, hanging from the top by a thread
OUT = (560, 373)
HEAVY = 26 * 1024            # past it, a lower quality (a grainy scan)
# Cards the scans name in their own way.
ALSO = {
    'Woodland Creatures': 'creature della foresta', 'Staff': 'bastone', 'Carpet': 'tappeto', 'Anita and Roger': 'rudy e anita',
    'It\'s a Vacation': 'e una vacanza',
    'The Black Cauldron': 'reliquia la pentola magica', 'The Power of the Black Cauldron': 'reliquia la pentola magica 2',
    'Syndrome\'s Remote': 'telecomando',
    'Omnidroid v.X8': 'omnidroide v 8', 'Omnidroid v.X9': 'omnidroide v 9', 'Omnidroid v.10 Destroyed': 'omnidroide v 10 2',
    'Buzz Lightyear': 'buzz lightyear in modalita demo guardiano 2', 'Demo Mode Buzz Lightyear': 'buzz lightyear in modalita demo guardiano',
}


def slug(s):   # as cards.js (cardImgSrc)
    s = unicodedata.normalize('NFD', s.lower())
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r'[\u0300-\u036f\'’]', '', s)).strip('-')


def loose(s):  # to compare names: no accents, signs or first article
    s = re.sub(r"['’]", ' ', s.lower())
    return re.sub(r'^(il|lo|la|i|gli|le|l|the)-', '', slug(s))


def read(scan):
    img = cv2.imdecode(np.fromfile(scan, 'uint8'), cv2.IMREAD_UNCHANGED)
    return img if img.shape[0] == H else cv2.resize(img, (round(img.shape[1] * H / img.shape[0]), H), interpolation=cv2.INTER_AREA)


def medallions(img):   # the circles where the medallion can be, the likeliest first
    gray = cv2.medianBlur(cv2.cvtColor(img[25:185, 25:195, :3], cv2.COLOR_BGR2GRAY), 3)
    found = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1, 20, param1=120, param2=18, minRadius=46, maxRadius=57)
    return [] if found is None else [(x + 25, y + 25) for x, y, _ in found[0]]


def art_end(img):   # the row where the art gives way to the text's panel
    rows = img[..., :3].astype(int)
    steps = np.median(np.abs(rows[447:496] - rows[443:492]).max(2), axis=1)
    return 445 + int(np.argmax(steps > steps.max() * 0.75))   # the first, over the panel's own frame


def clean(img, at):   # the medallion (at its center) and the card's round corners, redrawn
    h, w = 500, img.shape[1]
    if img.shape[2] == 4 and img[0, 0, 3] < 250:
        corners = cv2.dilate((img[:h, :, 3] < 250).astype('uint8'), np.ones((5, 5), 'uint8'))
    else:
        y, x = np.mgrid[:h, :w]
        dx, dy = np.maximum(np.maximum(38 - x, x - (w - 39)), 0), np.maximum(38 - y, 0)
        corners = (np.hypot(dx, dy) > 34).astype('uint8')
    img = img[:h, :, :3].copy()
    if at:
        hole = corners.copy()
        x, y = (round(float(v)) for v in at)
        cv2.circle(hole, (x, y), RADIUS, 1, -1)
        cv2.rectangle(hole, (x - 7, 0), (x + 7, y), 1, -1)
        end = art_end(img) - 5   # the panel under the art stays out of what the model sees
        part = cv2.copyMakeBorder(img[:end, :512], 0, 512 - end, 0, 0, cv2.BORDER_REFLECT)
        mask = cv2.copyMakeBorder(hole[:end, :512], 0, 512 - end, 0, 0, cv2.BORDER_CONSTANT)
        names = [i.name for i in LAMA.get_inputs()]
        rgb = part[..., ::-1].transpose(2, 0, 1)[None].astype('float32') / 255
        drawn = LAMA.run(None, {names[0]: rgb, names[1]: mask[None, None].astype('float32')})[0][0].transpose(1, 2, 0)[:end, :, ::-1]
        soft = np.maximum(cv2.GaussianBlur(hole[:end, :512].astype('float32'), (0, 0), 1.2), hole[:end, :512])[..., None]
        img[:end, :512] = np.clip(drawn * soft + img[:end, :512] * (1 - soft), 0, 255).astype('uint8')
        corners[:, :512] = 0
    return cv2.inpaint(img, corners, 3, cv2.INPAINT_TELEA)


def main(folder):
    folder = Path(folder)
    villain = folder.name
    deck = json.loads((ROOT / 'asset/data/villain-decks.json').read_text())[villain]
    names = json.loads((ROOT / 'asset/data/card-names.it.json').read_text()).get(villain, {})
    out = ROOT / 'asset/cards' / slug(villain)
    out.mkdir(parents=True, exist_ok=True)
    cards = deck['villain'] + deck['fate'] + [c for e in deck.get('extra', []) for c in e['cards']]
    cards += [c['back'] for c in cards if c.get('back')]
    scans = {}
    for f in sorted(folder.rglob('*')):
        if f.suffix.lower() in ('.webp', '.png', '.jpg', '.jpeg', '.avif'):
            name = re.sub(r'^[cfx]-|-[0-9a-f]{6}$', '', f.stem).replace('_', ' ')
            name = loose(re.sub(r'\s*\(' + re.escape(villain) + r'\)', '', name, flags=re.I))
            scans[f'{f.parent.name}/{name}' if name in scans else name] = f
    jobs, left = [], []
    for card in cards:
        keys = [loose(n) for n in (ALSO.get(card['name']), names.get(card['name']), card['name']) if n]
        hit = next((k for k in keys if k in scans), None)
        left.append((card, keys)) if hit is None else jobs.append((card, scans.pop(hit)))
    for card, keys in left:   # a name written a little differently
        near = [m for k in keys for m in difflib.get_close_matches(k, scans, 1, 0.75) or [x for x in scans if x.startswith(k + '-')][:1]]
        if near:
            print(f'  {card["name"]}: {scans[near[0]].name}, check it')
            jobs.append((card, scans.pop(near[0])))
        else:
            print(f'  no scan of {card["name"]} ({names.get(card["name"], "")})')
    # The other pictures of a card whose versions differ in their art (cards.js).
    for card, _ in list(jobs):
        keys = [loose(n) for n in (names.get(card['name']), card['name']) if n]
        others = [x for x in sorted(scans) if any(x.startswith(k + '-') for k in keys)] if card.get('arts') else []
        for i, x in enumerate(others, 2):
            jobs.append(({**card, 'name': f'{card["name"]} {i}'}, scans.pop(x)))
    for f in scans.values():
        print(f'  not used: {f.parent.name}/{f.name}')
    # A circle in the art can pass for the medallion: the one nearest to its usual place.
    images = [(card, read(scan)) for card, scan in jobs]
    circles = [medallions(img) if card.get('cost') is not None else [] for card, img in images]
    usual = np.median([c[0] for c in circles if c] or [(96, 101)], axis=0)
    for (card, img), found in zip(images, circles):
        at = min(found, key=lambda c: np.hypot(*(np.array(c) - usual)), default=None)
        if card.get('cost') is not None and (at is None or np.hypot(*(np.array(at) - usual)) > 14):
            print(f'  {card["name"]}: no medallion found, check it')
            at = None
        save(card, clean(img, at), art_end(img), out)
    files = list(out.glob('*.webp'))
    print(f'{villain}: {len(files)} pictures, {sum(f.stat().st_size for f in files) // 1024} KB')


def save(card, art, end, out):
    bottom, w = end - 5, art.shape[1]
    ratio = OUT[0] / OUT[1]
    h = min(bottom - 6, (w - 16) / ratio)   # clear of the card's edges, never stretched
    x, y = (w - h * ratio) / 2, bottom - h
    crop = art[round(y):bottom, round(x):round(w - x)]
    small = cv2.resize(crop, OUT, interpolation=cv2.INTER_AREA)
    for quality in (78, 70, 62, 54):
        data = cv2.imencode('.webp', small, [cv2.IMWRITE_WEBP_QUALITY, quality])[1]
        if len(data) <= HEAVY:
            break
    (out / f'{slug(card["name"])}.webp').write_bytes(data.tobytes())


options = onnxruntime.SessionOptions()
options.intra_op_num_threads = 3   # room for a few of these at once
LAMA = onnxruntime.InferenceSession(sys.argv[1], options, providers=['CPUExecutionProvider'])
for f in sys.argv[2:]:
    main(f)
    sys.stdout.flush()
