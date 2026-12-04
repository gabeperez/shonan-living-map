# Scaling the Shonan map to all of Japan: plan

Status: research and pipeline prototype only. Nothing here is wired into `site/`. Checked 2026-12-04.

Files in this folder:

| File | What it does |
|---|---|
| `fetch_sources.sh` | Downloads every source below, one request at a time with a pause, skipping files already present |
| `build_pref.py <pp>` | Generalised `build/build.py`: municipalities, oaza, chome, J-SHIS, address index, island groups for any prefecture |
| `hazard_pref.py <pp>` | Generalised `build/hazard.py` + `hz_split.py` (tsunami / flood / sediment exposure and display tiles) |
| `build_mic.py` | Nationwide municipal Japanese/foreign resident series 2014–2026 (replaces Kanagawa's own Excel files) |
| `out/<pp>/` | Prototype output for 01 Hokkaido, 13 Tokyo, 22 Shizuoka, 42 Nagasaki, 46 Kagoshima, 47 Okinawa; `out/national/mic.json` |

Not touched: `site/`, `build/`, `raw/housing/`. Read only: `raw/isa/000040228086.xlsx`, `raw/post/latest.csv`, `raw/n03_13`, `raw/n03_22`.

---

## 1. Sources (all free, official, no keys)

"Verified" means I downloaded the file (or got HTTP 200 with a matching Content-Length) and parsed it.

### 1.1 Census 2020 small-area Table 2 (foreign population by chome)

- Download: `https://www.e-stat.go.jp/stat-search/file-download?statInfId=<ID>&fileKind=1`
- ID = `000032163094 + 15 × (pref − 1)`. Prefecture 01 = 000032163094, 14 = 000032163289, 47 = 000032163784. All 47 IDs were read off e-Stat's listing pages (`toukei=00200521&tstat=000001136464&tclass1=000001136472&tclass2=000001159874…000001159920`) and the formula matches every one.
- **Verified: all 47 downloaded** (`raw/census/01.csv … 47.csv`, 25 MB total). `14.csv` is byte-identical to the project's `raw/census2020_t2_chome.csv`.
- Same layout everywhere: cp932 (the server says UTF-8; it is not), 4 title rows, header on line 5, leading index column, levels 1/2/3/4, 秘匿 rows folded into a 合算 target. There is no nationwide file.
- National totals from the 47 files: population **126,146,099**, foreign **2,402,460** (both equal the published 2020 census figures).

### 1.2 Census 2020 small-area boundaries

- One zip per prefecture works (47 downloads, not ~1,900):
  `https://www.e-stat.go.jp/gis/statmap-search/data?dlserveyId=A002005212020&code=<pp>&coordSys=1&format=shape&downloadType=5&datum=2011`
  (the same URL with a 5-digit city code gives the per-city zip the Shonan build used).
- **Verified:** 01 (15.4 MB zip), 13 (5.7 MB), 22, 47 (4.3 MB). Contents `r2ka<pp>.shp/dbf/shx/prj`, ASCII member names, JGD2011 degrees, cp932 dbf, 29 fields (KEY_CODE, PREF, CITY, S_AREA, HCODE, AREA, …). HCODE 8154 = water.
- Not verified: the other 43 zips (same URL pattern; sizes unknown, estimate 200–400 MB total).

### 1.3 MLIT N03 administrative boundaries

- Per prefecture: `https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2024/N03-20240101_<pp>_GML.zip` (zip holds GML + Shapefile + GeoJSON).
- Editions available: 2024 (what `build/` uses), 2025, **2026 (latest, 445 MB for 47 prefectures; nationwide single file 766 MB)**. Codes 52–59 on the page are regional bundles; ignore them.
- **Verified:** 01 (53.4 MB) and 47 (13.9 MB) 2024 edition downloaded and built; 13, 14, 19, 22 already in `raw/`.
- Recommendation: stay on the 2024 edition until the census side is reconciled, then move to 2026 in one step (see risk R3).

### 1.4 Hazards (MLIT National Land Numerical Information)

| Layer | URL pattern | Coverage | 47-pref download size |
|---|---|---|---|
| A40 tsunami | `…/A40/A40-<yy>/A40-<yy>_<pp>_GML.zip` | Newest year differs per prefecture (16–24); `fetch_sources.sh` has the table. **None** for 09 10 11 19 20 25 29 (landlocked) and 37 Kagawa (not distributed) | 1,415 MB (39 prefs) |
| A31a flood | `…/A31a/A31a-25/A31a-25_<cc>_<10\|20>_<GML\|SHP\|GEOJSON>.zip` | `_10` = forecast/notification rivers, `_20` = other rivers (it is **not** planned vs maximum scale; that split is the folders 10_計画規模 / 20_想定最大規模 inside). No `_20` for 05 28 30–36 41 42 45. **National rivers are only in the bureau files, codes 81–89** | GeoJSON: 1,548 MB (`_10` prefs) + 635 MB (`_20`) + 1,662 MB (bureaus) |
| A33 sediment | `…/A33/A33-25/A33-25_<pp>_<GML\|SHP\|GEOJSON>.zip`, nationwide `A33-25_00_*` | All 47 (2025 edition, April 2026). 神奈川 京都 和歌山 広島 長崎 鳥取 are 条件付公開 | GeoJSON 453 MB |
| N02 rail | `…/N02/N02-25/N02-25_GML.zip` (nationwide only) | Lines + stations, UTF-8 and SJIS copies, GeoJSON included | 14.9 MB |

Base: `https://nlftp.mlit.go.jp/ksj/gml/data`. Sizes are the datalist pages' own figures (MiB, they matched Content-Length on every file checked).

- **Verified by download + build:** A40-16_47 (37.9 MB), A31a-25_47_10/_20 GeoJSON, A33-25_47 GeoJSON, A40-23_13 (8.7 MB), A31a-25_13_10/_20 GeoJSON, A33-25_13 GeoJSON.
- A31a-25 now ships GeoJSON, so the regex GML parser in `build/hazard.py` is no longer needed (A31a_205 = depth rank, same codes as `waterDepth`).
- Gotcha: the A31a/A33 GeoJSON zips store paths with Windows backslashes (`20_想定最大規模\A31a-20-….geojson`); after the cp932 unzip they become single file names containing `\`. `hazard_pref.py` globs for that.
- Licence notes: A40 terms differ per prefecture (Kyoto and Nagasaki ask to be contacted before commercial use).

### 1.5 Earthquake: J-SHIS 2024 (average case, all earthquakes)

**Bulk download exists**, so per-point fetching is unnecessary.

- All Japan, CSV, 250 m mesh: `https://www.j-shis.bosai.go.jp/map/JSHIS2/data/P/Y2024/MAP/AVR/P-Y2024-MAP-AVR-TTL_MTTL.zip` (188,942,245 bytes zipped; one CSV of 1.59 GB, 5,989,019 lines).
- Per 1st-level mesh: `…/P/Y2024/MAP/AVR/TTL_MTTL/P-Y2024-MAP-AVR-TTL_MTTL-<mesh4>.zip` (5339 = 4.98 MB); Shapefile variant under `…/TTL_MTTL/SHAPE/P-Y2024-MAP-AVR-TTL_MTTL-SHAPE-<mesh4>.zip`. There is no all-Japan Shapefile (404).
- URL scheme recovered from the download page's own script (`raw/hazard/dl.js`, unpacked): file `P-<epoch>-MAP-<case>-<eq>[-SHAPE][-<mesh>].zip` under `data/` + one folder per dash-separated part.
- Columns: `CODE, T30_I45_PS, T30_I50_PS, T30_I55_PS, T30_I60_PS, …` with CODE the 10-digit JIS X 0410 250 m mesh.
- **Verified:** for all 1,155 Kanagawa meshes the existing build fetched from the point API, the bulk file has identical I55/I60 values (0 mismatches). `build_pref.py` computes the mesh code for each chome's representative point (`mesh250()`; matched the API's mesh code for 1,120/1,120 chome) and looks values up. A whole-file scan takes about 3 s.
- Coverage: a few points get no value (Hokkaido 19 of 16,115; Tokyo 2 of 5,474; Okinawa 1 of 1,275), all tiny islets or coastal slivers outside J-SHIS's computed land mesh. They stay `null`.
- For reference only: the per-point API route would be ~222,700 requests (220,814 small areas + ~1,900 municipalities); at the current 0.35 s pause that is at least 21.6 h, likely 35–40 h with response time (response time not measured).

### 1.6 Residents by municipality, nationwide, with a time series

**Use MIC 住民基本台帳 (市区町村別)** for the trend and the Japanese/foreign split; keep ISA for nationality and status detail.

MIC 住民基本台帳に基づく人口、人口動態及び世帯数:
- One series: 1 Jan **2014–2026** (13 years), total / 日本人住民 / 外国人住民 in separate files of identical layout. (2013 exists too but is dated 31 March; left out.)
- 2026 files are on soumu.go.jp (`/main_content/000892952.xlsx` total, `000892956.xlsx` Japanese, `000892960.xlsx` foreign); every year including 2026 is also on e-Stat (`file-download?statInfId=<id>&fileKind=0`, IDs in `fetch_sources.sh`). 2014–2020 are `.xls` (need `xlrd`), 2021+ `.xlsx`.
- Rows: prefectures, every municipality, the 23 Tokyo wards, every 政令市 total **and** its wards, plus 郡 and 島しょ subtotals (dropped). 6-digit code with check digit; the first 5 digits join to N03, census and ISA.
- **Verified:** all 26 files downloaded and parsed by `build_mic.py` → `out/national/mic.json` (396 KB, 1,970 codes × 13 years). Japan foreign residents 2,003,379 (2014) → 4,031,159 (2026). For Kanagawa municipalities the series equals the trend in the current `site/data/kanagawa.json` exactly (spot-checked 10 municipalities × 3 years, all equal), and it fills gaps the prefecture's files had (e.g. Kawasaki wards 2015).
- The 6 Northern Territories villages appear with 0 residents every year; `build_mic.py` drops them so the map shows "no data", not zero.

ISA 在留外国人統計 (toukei=00250012), half-yearly:
- Clean flat files (municipality × nationality × status) exist only for **2023-12 (000040186957)** and **2024-06 (000040228086)**.
- From 2024-12 on (000040292373, 000040379766 = 2025-06, 000040472266 = 2025-12) the detail is inside a Power Pivot data model; openpyxl/pandas only see the cached pivot (municipality totals). Small values are suppressed. Getting nationality × status for 2025 would need a tool that reads the xlsx data model; not attempted.
- Earlier years (2012–2023-06) have municipality tables with top nationalities only (第7表 / 第3表).

### 1.7 Address search index

`raw/post/latest.csv` (geolonia japanese-addresses, MIT; Digital Agency address registry + MLIT location reference): 277,656 rows, 47 prefectures, kanji/kana/romaji + one point per 大字町丁目 (or 小字).

- No rows for the six Northern Territories villages (correct; nothing to invent).
- **Stale codes:** it still carries Hamamatsu's seven pre-2024 wards (22131–22137). `build_pref.py` re-homes each address row by its point into the current ward (22138–22140) and has a small romaji override for the three new wards.
- 467 rows have no coordinates; they are skipped.
- Postal codes are not in this file and Japan Post's KEN_ALL pages return HTML to scripted requests, so postcode search needs another route (not researched further).

Split per prefecture (measured over the whole file):

| Variant | Rows | Raw | gzip | Largest prefecture |
|---|---|---|---|---|
| One row per 大字町丁目 (what `build_pref.py` writes: code index, name, romaji, lon, lat at 4 dp) | 190,423 | 9.6 MB | 2.5 MB | 01 Hokkaido 1.49 MB raw / 301 KB gz |
| Including 小字 rows (87,251 more) | 277,189 | 15.1 MB | 3.9 MB | 23 Aichi 2.3 MB raw / 531 KB gz |

Measured per prefecture with `build_pref.py`: 01 1,491 KB (301 KB gz), 13 289 KB (69 KB gz), 22 170 KB (54 KB gz), 47 55 KB (16 KB gz). Smallest prefectures (37 Kagawa, 41 Saga, 47 Okinawa) are 50–60 KB.

Recommended search flow: the first load carries only prefecture + municipality names (≈1,900 rows, ja + en, ~80 KB raw, estimate); typing a place inside the current prefecture uses that prefecture's `addr.json` (fetched on first keystroke); a "search all Japan" action loads the other files on demand (2.5 MB gz in total).

---

## 2. Sizing

### 2.1 National counts

From the 47 census files (2020 geography):

| Level | Count | Source |
|---|---|---|
| Map units at municipality level (municipalities, with 政令市 split into wards) | **1,896** in 2020; **1,892** in 2026 (Hamamatsu 7 wards → 3) | census level-1 rows; MIC 2026 |
| …of which 政令市 wards / 政令市 | 171 / 20 (2026) | MIC 2026 |
| Municipalities proper (incl. 23 Tokyo wards) | 1,741 | MIC 2026 |
| Oaza (level 2 + 3) | **102,874** | census |
| Leaf small areas = chome polygons (level 2 + 4) | **220,814** | census |
| Hidden (秘匿) small areas | 7,052 | census |
| Extra N03 units with no data | 6 Northern Territories villages, plus `<pp>000` 所属未定地 polygons in 13 and 47 (and possibly others) | N03 |

Largest prefectures by small areas: Hokkaido 22,606, Aichi 14,138, Hyogo 9,732, Kyoto 9,206, Osaka 8,729.

### 2.2 Measured prototype output (4 prefectures, `out/<pp>/sizes.json`)

Simplification: municipalities `interval=120` m, chome `interval=20` m, oaza `interval=40` m (mapshaper, `keep-shapes`). Percent-based simplification (the Shonan build's 6% / 22%) kept far too much on long coastlines: Hokkaido's municipality layer was 2.3 MB at 6% vs 0.9 MB at 120 m; Okinawa's 895 KB vs 116 KB.

| Pref | Units | Oaza | Chome | `pref.json` (munis + census + ISA + J-SHIS) | `oaza/` per muni: total, max | `chome/` per muni: total, median, max | `addr.json` | Build time |
|---|---|---|---|---|---|---|---|---|
| 01 Hokkaido | 188 (+6 no data) | 7,159 | 22,587 | 901 KB (228 gz) | 10.2 MB, 360 KB | 18.5 MB (3.8 gz), 78 KB, 960 KB | 1,491 KB | 19 s |
| 13 Tokyo | 62 (+所属未定地) | 1,668 | 5,597 | 175 KB (39 gz) | 1.5 MB, 136 KB | 3.8 MB (0.7 gz), 46 KB, 268 KB | 289 KB | 11 s |
| 22 Shizuoka | 39 | 3,006 | 4,802 | 160 KB (39 gz) | 3.4 MB, 241 KB | 5.6 MB (1.2 gz), 109 KB, 426 KB | 170 KB | 12 s |
| 42 Nagasaki | 21 | 1,948 | 3,535 | 148 KB (40 gz) | 2.7 MB, 446 KB | 4.9 MB (1.0 gz), 260 KB, 683 KB | 106 KB | 15 s |
| 46 Kagoshima | 43 (+所属未定地) | 1,395 | 1,760 | 197 KB (52 gz) | 2.5 MB, 276 KB | 4.0 MB (0.9 gz), 70 KB, 481 KB | 82 KB | 13 s |
| 47 Okinawa | 41 (+所属未定地) | 819 | 1,265 | 116 KB (29 gz) | 1.0 MB, 85 KB | 1.7 MB (0.4 gz), 31 KB, 139 KB | 55 KB | 10 s |

For comparison, today's Shonan site ships 1.1 MB `chome.json` + 720 KB `oaza.json` for 12 municipalities.

Shipping oaza as separate polygons is wasteful: oaza outlines are a subset of chome edges. Per-municipality **TopoJSON of the chome layer only, with oaza built in the browser by `topojson.merge`** (topojson-client from jsdelivr), measured:

| Municipality | chome + oaza GeoJSON | chome TopoJSON (q=1e5) |
|---|---|---|
| 13104 Shinjuku | 145 KB (27 KB gz) | 55 KB (17 KB gz) |
| 01204 Asahikawa (largest file) | 1,274 KB (203 KB gz) | 671 KB (149 KB gz) |
| 47201 Naha | 209 KB (39 KB gz) | 77 KB (23 KB gz) |
| 22138 Hamamatsu Chuo | 576 KB (114 KB gz) | 159 KB (50 KB gz) |

### 2.3 National extrapolation (estimate, not measured)

- Small-area geometry, all Japan: the six samples average 1.51 KB of chome + oaza GeoJSON per small area (0.32 KB gzipped), which × 220,814 ≈ **335 MB as GeoJSON (≈ 70 MB gz)**. Chome-only TopoJSON was 28–53 % of that raw and 44–74 % gzipped in the four municipalities tested, so ≈ **95–180 MB raw, ≈ 30–53 MB gz**. Hokkaido is 57 % of the sampled areas and rural Nagasaki/Kagoshima files are heavy per area, so treat this as ±50 %.
- Municipality layers, per prefecture at 120 m: 116–901 KB; all 47 together roughly 6–10 MB (estimate from 5 prefectures).
- National first-load layers, measured on 5 prefectures and extrapolated: municipality polygons at 1 km simplification ≈ 103 KB for Hokkaido and 11–18 KB for the others → **≈ 0.8 MB raw / ~150 KB gz for all 1,892 units**; prefecture outlines at 2 km ≈ **50–100 KB raw** (Hokkaido 6 KB, others ~1 KB) (islands under 1 km² dropped at this zoom).
- MIC series 396 KB (could be split per prefecture, ~8 KB each).
- Hazard display tiles (measured): Okinawa at the Shonan tolerances 15.8 MB (tsunami alone 11 MB, one municipality 2.3 MB); at 3× tolerance (~25 m) 5.4 MB (tsunami 3.3 MB, max file 686 KB). Shonan's existing `hz/` is 8.5 MB for 12 municipalities. Tokyo at 3×: 19.5 MB without national rivers (2.4). Nationally, hazard tiles are likely the single largest payload (rough guess 200–500 MB at 3× tolerance; measured on two prefectures only).
- Number of files if every municipality gets chome + 3 hazard tiles: ≈ 1,892 × 4 ≈ 7,600 + 47 × 3 per-prefecture files.

### 2.4 Hazard samples

`hazard_pref.py` run with `HZ_TOL_X` = simplification tolerance multiple of the Shonan build's (8 m tsunami/flood, 6 m sediment).

| Pref | Inputs | Tolerance | Tsunami tiles | Flood tiles | Sediment tiles | `hazard.json` | Run time |
|---|---|---|---|---|---|---|---|
| 47 Okinawa | A40-16 (135,165 polys), A31a-25 _10+_20 (10,879), A33-25 (3,274) | 1× | 42 files, 11.0 MB, max 2.3 MB | 26 files, 1.9 MB | 37 files, 2.9 MB | 92 KB | 101 s |
| 47 Okinawa | same | 3× | 3.3 MB, max 686 KB | 0.8 MB | 1.3 MB | 92 KB | 99 s |
| 13 Tokyo | A40-23 (33,124), A31a-25 _10+_20 (261,312), A33-25 (30,043); **no bureau-83 national rivers** | 3× | 10 files, 155 KB | 54 files, 15.4 MB, max 1.0 MB | 58 files, 3.9 MB, max 644 KB | 325 KB | 462 s |

Tokyo's flood tiles are large even without the national rivers (Arakawa, Tama, Edogawa), which would add more. For a national build: use 3× tolerance or more for flood, consider merging depth classes at prefecture zoom, and budget roughly 20–30 MB per large prefecture before national rivers. Unioning 261k flood polygons dominated Tokyo's run time; a full 47-prefecture run is probably a few hours on one machine (estimate, not timed).

---

## 3. Islands and edge cases

| Case | What the data does | Handling in the prototype |
|---|---|---|
| Izu islands (13361–13402) | Separate polygons 100–300 km south of the mainland; census and MIC cover them | Become "jump" regions (大島・新島・三宅 / 八丈 / 青ヶ島) in `summary.json` |
| Ogasawara (13421) | 4,812 N03 polygons, spans to Minamitorishima (153.99°E) and Okinotorishima (20.42°N); census + MIC cover the village | One municipality; jump region bbox is the inhabited Chichijima/Hahajima cluster, the far islets are tiny clusters with no people and are not jump targets. At national zoom they fall under the 1 km² island filter, so Okinotorishima (≪1 km²) disappears unless drawn as a marker (decision needed) |
| Okinawa main + Kerama, Kume etc. | Within 0.25° of each other | One "home" cluster (pop 1.36 M) |
| Sakishima (Miyako, Yaeyama, Yonaguni, Tarama), Daito | 300–400 km from Naha | Five jump regions; Okinawa's full bbox spans 122.9–131.3°E |
| Amami (46) | Between Kyushu and Okinawa | **Built.** Jump regions: 奄美市・徳之島町・瀬戸内町 group (Amami Oshima, Kikai, Tokunoshima, Okinoerabu chain; pop 99,166), 与論町 (5,115), 十島村 (740). Tanegashima/Yakushima stay in the home view. Kagoshima also has a 46000 所属未定地 polygon |
| Tsushima, Iki, Goto (42) | Iki ~20 km off Kyushu, Tsushima ~50 km beyond Iki, Goto linked to the mainland by a chain of small islands | **Built.** Only 対馬市 becomes a jump region (28,502). Goto and Iki stay inside the home bbox (128.59–130.38°E) because the islet chain keeps gaps under 0.25°. If Goto deserves its own button, add it by hand or lower the gap for 42 |
| Northern Territories (01695–01700) | In N03 (2024) as 6 villages; **no census rows, no ISA rows, MIC rows all 0, no address rows** | Drawn as outlines with `nodata: "northern_territories"` and nothing else: no figures, no J-SHIS, excluded from framing and from the prefecture's municipality count; `build_mic.py` drops their zero rows. UI text should say "No Japanese statistics are published for this area" and nothing more |
| 所属未定地 `<pp>000` (13000 Tokyo, 47000 Okinawa) | N03 polygons with no municipality | `nodata: "unassigned"` |
| Census areas with no current code | Hamamatsu 2020 wards 22131–22137 (merged into 22138–22140 on 2024-01-01); Tokyo 13199 (no-name area in Tokyo Bay, in the boundary file only) | Re-homed by representative point into the current ward; Hamamatsu ward totals rebuilt from leaves and flagged `census.derived: true` (sum of the three = 790,680 vs 790,718 in the census level-1 rows for the old wards; the 38 gap sits in hidden/unnamed areas. Foreign residents: 22,368 in both) |
| Uninhabited islets in the boundary file | e.g. Tokyo KEY_CODE `13` rows under 青ヶ島 (Torishima etc.) | Land with no census row: drawn grey, no figures |

### Camera framing and navigation

- `summary.json` gives each prefecture a **home** bbox (the cluster holding most people, ignoring no-data areas) and a list of **jump** regions (other inhabited clusters, gap > 0.25°). Examples: Tokyo home = 138.94–139.92°E, 35.50–35.90°N, plus 4 island jumps; Okinawa home = main island, plus Miyako, Ishigaki/Taketomi, Daito, Yonaguni, Tarama; Hokkaido and Shizuoka have no jumps.
- Fitting to the full bbox does not work for Tokyo (138.9–154.0°E, 24.2–35.9°N) or Okinawa.
- National view: Japan with the Ryukyu arc and Ogasawara is ~31° wide. Recommend (a) a home view of Kyushu–Hokkaido, (b) a fixed **inset** for Okinawa/Sakishima and one for Ogasawara (the convention on Japanese national maps; deck.gl can draw a second `MapView` with its own viewport), and (c) a "jump to" control listing the prefecture's jump regions when drilled in. Inset vs jump-only is a design call.

### Drill levels nationally

`Japan → prefecture → municipality (ward for the 20 政令市; Tokyo's 23 special wards are municipalities) → oaza → chome`.

- 政令市: the municipality layer shows wards (as Shonan does for Yokohama/Kawasaki/Sagamihara). Each ward carries `parent`; MIC also gives the city total under its own code (e.g. 22130), which must never be added to the wards.
- Where an oaza has no chome (level 2), oaza and chome are the same polygon; the UI can skip the chome step there.
- Hokkaido rural areas are dominated by large 字 polygons with many hidden rows (1,491 hidden, 21 % of Japan's 7,052).

---

## 4. Recommended architecture

Constraints: static multi-file artifact, scripts only from unpkg/jsdelivr/cdnjs, no runtime calls to other origins, all data under `data/`.

**Recommendation: hierarchical static JSON tiles keyed by code, not PMTiles.**

```
data/japan.json                 47 prefecture outlines (2 km) + per-pref totals, bbox, home/jump      ~100 KB
data/munis.json                 all ~1,892 units at 1 km + MIC 2026 + census totals (lazy, after paint) ~0.8 MB
data/names.json                 prefecture + municipality names ja/en for search                      ~80 KB
data/mic.json                   2014–2026 series (or split per prefecture)                             ~400 KB
data/p/<pp>/pref.json           units at 120 m + census + ISA + J-SHIS                                  0.1–0.9 MB
data/p/<pp>/addr.json           address index                                                           50 KB–1.5 MB
data/p/<pp>/hazard.json         exposure % per chome/oaza/unit                                          ~0.1–1 MB
data/c/<code>.topo.json         chome TopoJSON (oaza merged in browser)                                  median ~20–40 KB
data/hz/<kind>_<code>.json      hazard display tiles                                                    0–700 KB
```

Why not PMTiles/vector tiles: PMTiles needs HTTP range requests, and whether the artifact host honours `Range` is unverified; a national PMTiles archive would also exceed the 32 MiB per-file publish limit, so it would need splitting anyway. Deck.gl's `MVTLayer` from a CDN is fine, but pre-cutting ~200k polygons into z/x/y tiles multiplies file counts. Per-code JSON keeps the current app's model (one fetch per drill step) and every file stays small.

First load = `japan.json` + `names.json` (~200 KB). Every drill step fetches one file of usually < 300 KB (largest measured: 960 KB GeoJSON / 671 KB TopoJSON for Asahikawa).

Publishing: `publish_files` takes 256 files / 64 MiB per call and supports patch republishes, so ~8,000 files means ~30+ calls. **The artifact's total size and file-count cap is unknown** (risk R1).

---

## 5. Phased plan

1. **Data plumbing (no UI change).** Fetch census + boundaries + N03 for all 47; run `build_pref.py` for every prefecture; add `build_national.py` (prefecture outlines, national unit layer, names index, per-prefecture MIC split). Switch chome output to TopoJSON. Exit check: every census level-1 row maps to exactly one unit; census totals per prefecture equal the published figures (done for 01, 13, 22, 47 implicitly via national sum).
2. **App generalisation (in `site/`, by whoever owns it).** Replace the Kanagawa-specific loads with the hierarchy above; national view with insets + jump control; "no data" styling for Northern Territories and 所属未定地; MIC trend line for every unit.
3. **ISA detail.** Use 2024-06 (and 2023-12) flat files nationwide for nationality/status; decide whether to attempt the Power Pivot files for 2025.
4. **Earthquake.** Already in the per-prefecture build via the bulk J-SHIS file; split the 1.6 GB CSV once into per-prefecture 2-column files to speed rebuilds.
5. **Hazards.** `./fetch_sources.sh hazard` + `hazard_bureaus`, clip the bureau (national river) files to each prefecture, run `hazard_pref.py`. Budget the largest payload here; consider 3× tolerance and dropping tsunami classes below 0.3 m at prefecture zoom.
6. **Housing / rail.** Out of scope here (another agent owns `raw/housing/`). N02-25 is a single nationwide file; cut it per prefecture like the hazard tiles.
7. **Upgrade to 2025 census** small-area data when e-Stat publishes it (not checked whether it is out), and to N03 2026.

---

## 6. Open risks

- **R1 Artifact size limits.** Total MB / file-count cap per artifact not known. Whole-country output is likely 110–200 MB before hazards and 300–700 MB with them (hazard part extrapolated from 2 prefectures). If capped, fall back to: national + prefecture levels for all of Japan, chome and hazard tiles only for selected regions.
- **R2 National rivers missing from flood.** A31a prefecture files exclude 国管理河川; they are in bureau files 81–89 (Kanto 83 alone is 532 MB GeoJSON). Tokyo's flood layer from prefecture files alone misses the Arakawa/Tama/Edogawa systems. This probably also applies to the current Kanagawa build (Tama, Sagami lower reaches?): worth checking.
- **R3 Geography years differ.** Census 2020 boundaries vs N03 2024/2026 vs MIC 2026 codes vs the address dataset (still on 2020 Hamamatsu wards). The prototype re-homes by point; any 2025–2026 mergers or ward changes beyond Hamamatsu are not checked.
- **R4 Hidden areas.** 7,052 hidden small areas; the 合算 group logic is ported unchanged from the Shonan build and checked only through the per-prefecture totals.
- **R5 Hazard licence terms** differ by prefecture for A40, and 6 prefectures' A33 data is 条件付公開; read each 注意事項 file before publishing.
- **R6 ISA after 2024-06** is in Power Pivot models; nationality × status after mid-2024 is not readable with openpyxl.
- **R7 J-SHIS gaps** at a few coastal/islet points: shown as no value.
- **R8 English names.** Romaji comes from the address dataset (no macrons, e.g. "Ito" for 伊東). Wards created after 2020 need overrides (three added for Hamamatsu).
- **R9 Extreme islets** (Okinotorishima, Minamitorishima) vanish at national zoom with the 1 km² filter; draw as markers or accept.

## 7. Not verified

- Boundary zips and N03 for the 41 prefectures not built (URL patterns verified on 01 13 22 42 46 47).
- National-level sizes in 2.3 are extrapolations.
- Whether the artifact host serves gzip and honours Range requests.
- Whether any newer A40 edition fully replaces an older one for the same prefecture (Hokkaido has 2017, 2021, 2023 files).
- Whether 2025 Census small-area tables are published yet.
