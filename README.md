# DiVilytics | Disney Villainous Analytics

An unofficial companion web app for the *Disney Villainous* board game: record your games, track win rates, browse villain stats and leaderboards, and earn achievements.

**Live site:** [https://divilytics.github.io](https://divilytics.github.io)

This repository is the open-source **front-end client**. The backend runs on [Supabase](https://supabase.com) (Postgres, auth, and queries) and is **not** part of this repository.

## Branches and releases

- **`beta`** is where the work happens. Every push to it publishes [divilytics.github.io/beta](https://divilytics.github.io/beta/), the next version, which anyone can try (and join from the Account page, so the release opens the beta in that browser).
- **`main`** is the release, at [divilytics.github.io](https://divilytics.github.io). It only ever moves forward to `beta`: `git merge --ff-only beta`, never a commit of its own, so `git log main..beta` is what the beta has that the release doesn't yet.
- Since a release takes the whole beta, `beta` is always ready to ship: what isn't ready for everyone runs on the beta only, behind `IS_BETA` (`lang.js`).
- **What's new** (`asset/data/changelog.json` and `.it.json`) is one file for both: a week marked `"beta": true` shows on the beta only; releasing it means removing the mark.
- **Deploy:** one GitHub Pages workflow (`.github/workflows/pages.yml`) runs on a push to either branch and publishes both together, `main` at the root and `beta` under `/beta/`, each with its own version stamped on its scripts and data (`.github/stamp.py`). No build step.

## Checks and tests

The **Checks** workflow runs at every push to `main` or `beta` (a failure doesn't stop the deploy, but it turns the run red):

- `node tools/check-i18n.mjs`: interface text with no Italian translation, translations no longer used, placeholders that differ.
- `node tools/check-data.mjs`: the data files, What's new and its translation, no em dashes.
- `node tools/check-css.mjs`: no dead rules in style.css, the shared sizes as variables.
- `node --test tests/unit/*.test.mjs`: the site's logic in Node, nothing to install.
- `cd tests && npm ci && npx playwright install chromium && npm run smoke`: every page in a phone-sized browser, in English and Italian, as the release and as the beta, and the guided tours step by step.

See [tests/README.md](tests/README.md). Any user-facing text goes through `t()` (or `data-i18n` in HTML) with its Italian in `i18n/it.js`.

## Issues & Feedback

Found a bug or have a feature idea? Please [open an issue](https://github.com/DiVilytics/divilytics.github.io/issues).

## License & Attribution

The [MIT License](LICENSE) covers the client source code in this repository. The Supabase backend (schema, policies, functions) lives elsewhere and is not covered.

DiVilytics' own statistics, charts, game data, texts and mover photos are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): reuse them crediting "DiVilytics" with a link to https://divilytics.github.io/.

The game texts in `asset/data` are not covered by the MIT License either. In particular, the strategies:

- `strategies.it.json`: © Villainous Italia, all rights reserved, published here with their permission. Ask them before reusing it.
- `strategies.json`: from the [Disney Villainous Wiki](https://disney-villainous.fandom.com/wiki/Disney_Villainous_Wiki), by its contributors, under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), with layout, links and images adapted. Each entry links to its page and gives its revision.

*Disney Villainous* is a board game by [Ravensburger](https://www.ravensburger.us/). This is an unofficial, fan-made project and is **not** affiliated with, endorsed by, or sponsored by Ravensburger or Disney. Character names, likenesses, box art, and other game imagery are the property of their respective owners and are **not** covered by the MIT License above. Bundled character and box artwork was sourced from the [Disney Villainous Wiki](https://disney-villainous.fandom.com/wiki/Disney_Villainous_Wiki).
