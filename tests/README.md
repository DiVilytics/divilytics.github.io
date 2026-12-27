# Tests

Run from the repo's root unless noted. On GitHub the Checks workflow runs them all at every push to main or beta.

- `node tools/check-i18n.mjs`: Italian translations missing, unused, or with other placeholders.
- `node tools/check-data.mjs`: the data files parse; What's new and the tournament help match their translation; What's new weeks are Mondays with 1 to 3 points; no em dashes.
- `node tools/check-css.mjs`: no rule in style.css for a class or id nothing uses; spaces of 8, 16, 32 and heights of 36, 46 through the shared variables.
- `node --test tests/unit/*.test.mjs`: the site's logic in Node, nothing to install (`load.mjs` runs the scripts in a sandbox with stubs).
- `cd tests && npm ci && npx playwright install chromium` once, then `npm run smoke`: every page in a phone-sized browser, English and Italian, at `/` and `/beta/`, and the tours step by step (`tours.test.mjs`: also on the beta's menu at the bottom and on top, with each bubble readable and not over what it's about). It reads the real database as a signed-out visitor; analytics is blocked.

The database's own tests are in DiVilytics-Sync (`supabase/tests`).
