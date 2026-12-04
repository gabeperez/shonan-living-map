# ISA source workbooks

The original Excel files these extracts come from are archived in Cloudflare R2, bucket `japan-living-map-sources` (private), so the extracts can be rebuilt even if e-Stat removes a release. e-Stat remains the primary source: `build/scrapers/isa_releases.py` finds and downloads new releases through the e-Stat catalog API.

Download one: `cd cf && npx wrangler r2 object get japan-living-map-sources/<key> --file <out.xlsx> --remote`

| Release | R2 key | Table | SHA-256 |
|---|---|---|---|
| 2023-12 000040186957 t2 | isa/2023-12 000040186957 t2/_.xlsx |  |  |
| 2023-12 000040186955 a | isa/2023-12 000040186955 a/_.xlsx |  |  |
| 2024-06 000040228086 t2 | isa/2024-06 000040228086 t2/_.xlsx |  |  |
| 2024-06 000040228084 a | isa/2024-06 000040228084 a/_.xlsx |  |  |
| 2024-12 000040292373 t2 | isa/2024-12 000040292373 t2/_.xlsx |  |  |
| 2025-06 000040379766 t2 | isa/2025-06 000040379766 t2/_.xlsx |  |  |
| 2025-12 000040472266 t2 | isa/2025-12 000040472266 t2/_.xlsx |  |  |

t2: municipality x nationality x residence status (what the site uses). a: the release's companion summary table, kept for reference.
When a new release is processed, upload its workbook under isa/<YYYY-MM>/ and add a row here.
