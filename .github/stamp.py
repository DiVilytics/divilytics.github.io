# Stamps a version on every page's scripts and stylesheet (ui.js?v=…) and on the
# data files (ASSET_VERSION in config.js, which db.js adds to their addresses),
# so a browser never pairs a new file with an old one it kept: GitHub Pages lets
# browsers keep each file for 10 minutes, and a page mixing two releases breaks.
# Then it lists every file's fingerprint in offline-files.json: a new version's
# offline copy (offline.js) downloads only what changed. GitHub Pages dates every
# file anew at each deploy, so a browser alone can't tell.
# Run by the Pages workflow on the copy it deploys; the repository keeps none.
import hashlib
import json
import pathlib
import re
import sys

version = sys.argv[1]
root = pathlib.Path(__file__).resolve().parent.parent

# Local files only: not the CDN scripts, not the site-wide /asset/ paths.
ref = re.compile(r'((?:src|href)="(?!https?:|/)[^"?#]+\.(?:js|css))(?:\?v=[^"]*)?"')
for page in root.glob('*.html'):
    page.write_text(ref.sub(lambda m: f'{m.group(1)}?v={version}"', page.read_text()))

config = root / 'config.js'
config.write_text(re.sub(r"const ASSET_VERSION = '[^']*';", f"const ASSET_VERSION = '{version}';", config.read_text()))
# Not the pages (they change every time) nor the cards' pictures (not in the copy).
files = [*root.glob('*.js'), *root.glob('*.css'), *root.glob('i18n/*.js'), *root.glob('vendor/*.js'),
         *(f for f in root.glob('asset/**/*') if f.is_file() and 'cards' not in f.relative_to(root).parts)]
sums = {f.relative_to(root).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()[:16] for f in sorted(files)}
(root / 'offline-files.json').write_text(json.dumps({'version': version, 'files': sums}, separators=(',', ':')))
print(f'stamped {version}, {len(sums)} files')
