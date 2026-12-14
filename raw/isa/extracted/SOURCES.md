# ISA source workbooks

The original Excel files these extracts come from are archived in Cloudflare R2, bucket `japan-living-map-sources` (private), so the extracts can be rebuilt even if e-Stat removes a release. e-Stat remains the primary source: `build/scrapers/isa_releases.py` finds and downloads new releases through the e-Stat catalog API.

Download one: `cd cf && npx wrangler r2 object get japan-living-map-sources/<key> --file <out.xlsx> --remote`

| Release | R2 key | Table | SHA-256 |
|---|---|---|---|
| 2023-12 | isa/2023-12/000040186957_t2.xlsx | t2 | 851305f351c1ea2efbfff46d888b3778f5aff462a8bc10f758425cc238e0b688 |
| 2023-12 | isa/2023-12/000040186955_a.xlsx | a | 4d9e35d60994307df72b5bbb34968a882284d41f7bf8fd50fa4d399a5862c84b |
| 2024-06 | isa/2024-06/000040228086_t2.xlsx | t2 | 6b2a15a97896d6f140601264ded0da89833c9aa39e9f80dda221276c3d378b9f |
| 2024-06 | isa/2024-06/000040228084_a.xlsx | a | 90a565fa7c63da32eeded5a29386e4d9f25b19d0e46448f85dd37fecf35a235c |
| 2024-12 | isa/2024-12/000040292373_t2.xlsx | t2 | 9dc93c280f8e0762ed58f19779f4a2ec688668636d2cd10a0d98ee193914e953 |
| 2025-06 | isa/2025-06/000040379766_t2.xlsx | t2 | 2c7d27d2dd0436732992674915622eca360e64489fb01aca70edb363f11acd1b |
| 2025-12 | isa/2025-12/000040472266_t2.xlsx | t2 | d7cdb7d22ba02008a08fc0087b789a7c018f760ecfe1a4ef51d378ed3ec01326 |
| 2026-06 | isa/2026-06/000040545187_t2.xlsx | t2 | 6f325941401a2d57960eeb7cc7b7c738d7ec937eb8e68c3f1141a823eb62182f |

t2: municipality x nationality x residence status (what the site uses). a: the release's companion summary table, kept for reference.
When a new release is processed, upload its workbook under isa/<YYYY-MM>/ and add a row here.
