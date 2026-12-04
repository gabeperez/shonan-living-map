# Japan Living Map

3D map of Japan for people choosing where to live: foreign residents, safety (hazard zones, earthquake chance), housing prices and everyday life (income, clinics, schools, age and household mix), from prefecture down to chome. English and Japanese.

Live: https://shonan-living-map.perez-jg22.workers.dev

- `site/` the page (`index.html`) and its Kanagawa data; `japan/web/` the national data, loaded per prefecture and town.
- `cf/` the Cloudflare Worker: `build.mjs` assembles `cf/dist` from `site/` and `japan/web/`; `i18n.mjs` + `i18n/ja.json` make the Japanese version.
- `build/` and `japan/` the Python builders; `build/scrapers/` the fetchers for official sources (e-Stat, MLIT Reinfolib, Census small-area tables).
- `build/refresh.py` the weekly refresh; `.github/workflows/site.yml` runs it, commits changed data and deploys. Pushing to `main` deploys.

Raw downloads (tens of GB) are not in the repo; the inputs the weekly refresh needs are (`raw/housing/reinfolib_api`, `raw/estat_life`, `raw/isa/extracted`).
Keys are repo secrets (`REINFOLIB_KEY`, `ESTAT_APPID`, `CLOUDFLARE_API_TOKEN`), never files in the repo.
