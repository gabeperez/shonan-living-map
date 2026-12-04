# Market rents (archived)

SUUMO and CHINTAI asking-rent averages, shown to members signed in through Cloudflare Access until 2026-12-05.
Removed from the site so the repo can be public: both portals are commercial sites, and CHINTAI's policy forbids republishing its content.

- `suumo_soba.py`: fetches SUUMO 家賃相場 pages for Kanagawa (~30 min at 3 s a page) into `raw/housing/suumo/soba.jsonl`.
- `chintai_rent.py`: fetches CHINTAI 家賃相場 prefecture pages (~564 requests) into `raw/housing/chintai/<date>/rent.jsonl`.
- `rent_chintai.py`: turns the CHINTAI pages into `site/data/rent_chintai.json`.
- `build/housing.py --market` adds the SUUMO table (`rentMarket`) to `site/data/housing.json` again.

The page code that showed them (sign-in box, members-only rent tables, the Worker's `/members/*` routes with Access JWT checks)
is at git tag `archive/market-rent`. Bringing it back means re-adding that code and a Cloudflare Access application for `/members/*`.
Keep the data out of the public repo if you do.
