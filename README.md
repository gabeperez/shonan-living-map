# Japan Living Map

3D map of Japan for people choosing where to live: foreign residents, safety (hazard zones, earthquake chance), housing prices and everyday life (income, clinics, schools, age and household mix), from prefecture down to chome. English and Japanese.

Live: https://japan-resident-map.perez-jg22.workers.dev

- `site/` the page (`index.html`) and its Kanagawa data; `japan/web/` the national data, loaded per prefecture and town.
- `cf/` the Cloudflare Worker: `build.mjs` assembles `cf/dist` from `site/` and `japan/web/`; `i18n.mjs` + `i18n/ja.json` make the Japanese version.
- `build/` and `japan/` the Python builders; `build/scrapers/` the fetchers for official sources (e-Stat, MLIT Reinfolib, Census small-area tables).
- `build/refresh.py` the weekly refresh; `.github/workflows/site.yml` runs it, commits changed data and deploys. Pushing to `main` deploys.

Raw downloads (tens of GB) are not in the repo; the inputs the weekly refresh needs are (`raw/housing/reinfolib_api`, `raw/estat_life`, `raw/isa/extracted`).
Keys are repo secrets (`REINFOLIB_KEY`, `ESTAT_APPID`, `CLOUDFLARE_API_TOKEN`), never files in the repo.

## Data builds

Two GitHub Actions workflows produce every data file the site serves. Nothing is built on a personal computer.

| Workflow | When | What it rebuilds |
|---|---|---|
| `site.yml` | every push to `main` (deploy only); Mondays 05:00 JST (refresh + deploy); manual | e-Stat Life indicators, new ISA releases, Reinfolib sale prices (rolling 5 years), then `sales_nat`, `build_nb`, `build_life`, `build_who`, `build_ask`; commits what changed and deploys. A new ISA workbook is also copied to R2 (non-fatal). |
| `national.yml` | manual only | Everything in `japan/web/` for all 47 prefectures (geometry, Census, register, ISA, J-SHIS, hazard exposure, land prices, rents, sales), the national files and the Ask index; commits, then starts `site.yml` to deploy. |

Run the full national build:

```
gh workflow run national.yml                      # all 47 prefectures (a few hours)
gh workflow run national.yml -f prefs="13 14"     # only these; the rest keep their committed files
gh workflow run national.yml -f commit=false      # build and check, no commit
gh workflow run national.yml -f archive=true      # also copy the small sources to R2 (see below)
gh run watch                                      # follow it
```

How it runs:

1. `shared`: fetches the national inputs (MIC resident register 2014-2026, J-SHIS 2024 250 m mesh, the address list, the 2023 Housing and Land Survey tables, the nine MLIT bureau flood files for national rivers) and builds `japan/out/national/mic.json` and `site/data/rent_japan.json`.
2. `pref` (one job per prefecture, up to 20 at a time): `japan/fetch_sources.sh pref <pp>` (2020 and 2025 Census Table 2, 2020 small-area boundaries, N03 2026, L01/L02 2026, A40 tsunami, A31a-25 flood, A33-25 sediment), then `build_pref.py`, `hazard_nat.py`, `housing_nat.py`, `sales_nat.py`. Uploads `p a h l` and `c/<town>` files as an artifact.
3. `national`: puts the artifacts in place, fetches the 2025 Census neighbourhood tables (`build/scrapers/census25_nb.py`), runs `build_nb.py`, `build_national.py`, `build_who.py`, `build_ask.py`, `build_life.py`, `build_ask.py` again (Life reads the town list from the Ask index), checks with `japan/check_web.py` that every prefecture has its `p c n a h l w` files and prints row counts against the previous files, commits and pushes, then dispatches `site.yml` (a push made with the workflow token does not start other workflows).

Downloads are cached in Actions (keys name the source edition, e.g. `src-13-v1`, `jshis-Y2024-v1`, `bureaus-A31a-25-v1`), so reruns do not fetch them again; bump the key when an edition changes. Fetches are one at a time with a 3 s pause. Hazard raw files are about 12 GB unpacked, so they are fetched per prefecture job and never committed.

Where each input comes from:

| Input | Source | Fetcher |
|---|---|---|
| 2020 / 2025 Census small-area Table 2, 2020 boundaries | e-Stat | `japan/fetch_sources.sh census census25 bound` |
| 2025 Census neighbourhood tables (age, households, housing) | e-Stat API catalog | `build/scrapers/census25_nb.py` (ESTAT_APPID) |
| Municipal boundaries (N03 2026), land prices (L01/L02 2026), tsunami (A40), flood (A31a-25), sediment (A33-25) | MLIT National Land Numerical Information | `japan/fetch_sources.sh n03_26 land hazard hazard_bureaus` |
| Earthquake probability (J-SHIS 2024) | NIED J-SHIS | `japan/fetch_sources.sh jshis` |
| Residents by municipality 2014-2026 | MIC 住民基本台帳 via e-Stat | `japan/fetch_sources.sh mic` |
| Official rents (2023 Housing and Land Survey) | e-Stat | `japan/fetch_sources.sh hls` |
| Address search list | geolonia/japanese-addresses (MIT; Digital Agency address registry + MLIT location reference), pinned commit + SHA-256 | `japan/fetch_sources.sh post` |
| Foreign residents by nationality x status (ISA) | e-Stat | `build/scrapers/isa_releases.py`; extracts committed in `raw/isa/extracted` |
| Sale prices | MLIT Reinfolib API | `build/scrapers/reinfolib_api.py` (REINFOLIB_KEY); responses committed in `raw/housing/reinfolib_api` |
| Life indicators | e-Stat API | `build/scrapers/estat_life.py`; committed in `raw/estat_life` |

Downloaded source files are not in git. The originals (about 6 GB, unzipped copies left out) are kept as assets of the GitHub release `raw-backup`, listed with sha256 checksums in `raw/RAW_ARCHIVE.json`. `python3 -I build/raw_archive.py pull` restores them (or `pull raw/census2025_nb` for one entry); `push` uploads whatever changed.

Not rebuilt by either workflow (committed outputs, rebuilt by hand with `build/*.py` when needed):

- The Kanagawa page files `site/data/{kanagawa,oaza,chome,hazard,hz,neighbours,rail,stations,addr,popTrend,housing,meta}.json`. Their inputs include Kanagawa Prefecture's own Excel tables and the Reinfolib website CSV; `build/build.py`, `hazard.py`, `housing.py`, `pop_trend.py`, `addr.py` list them. `build_ask.py` reads `site/data/housing.json` for Kanagawa sale prices.
- Market rents (SUUMO, CHINTAI listing averages) were removed from the site on 2026-12-05, together with the member sign-in that guarded them. Their scrapers and builder are kept in `archive/market-rent/`, and the full working version (data, sign-in, page code) is at git tag `archive/market-rent`.

Source archive: small sources that are hard to re-fetch are copied to the private R2 bucket `japan-living-map-sources` (ISA workbooks under `isa/`, listed in `raw/isa/extracted/SOURCES.md`; with `archive=true`, `sources/census2020-t2/`, `sources/census2025-t2/`, `sources/mic/`, `sources/hls2023/`, `sources/geolonia-dcf2c3cc/`). Hazard files are not archived (12 GB; MLIT keeps old editions online).
