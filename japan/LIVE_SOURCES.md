# Live (call-at-runtime) official sources for the Japan map

Status: research only. Tested 2026-12-04 from a Mac with `curl`, and in a real Chrome tab on `https://example.com` (fetch, plus `<img crossOrigin>` drawn to a canvas and read back with `getImageData`). No sign-ups, no keys used.

Scope: a future standalone static site, optionally with one small Cloudflare Worker. The current Claude artifact cannot make outside calls, so none of this applies to it.

Legend: **Live** = a browser can call it directly (CORS `*`, no secret). **Worker** = callable only through a proxy (secret key, or no CORS). **Bulk** = no usable live API; keep downloading and precomputing.

---

## 1. Summary table

| # | Source | Live from browser? | CORS (tested) | Key | Terms (short) | Gives per-area values? |
|---|---|---|---|---|---|---|
| 1 | GSI 重ねるハザードマップ raster tiles (flood, duration, house collapse, inland, storm surge, tsunami, sediment, avalanche) | **Live** | `ACAO: *` on 200 **and** 404; canvas read-back works in Chrome | none | PDL 1.0; commercial OK; credit 「ハザードマップポータルサイト」 + note if processed. Sediment layers also carry KSJ per-prefecture conditions | Display tiles, but flat legend colours make **pixel sampling feasible** (class per pixel) |
| 2a | GSI address search `msearch.gsi.go.jp/address-search/AddressSearch` | **Live** | `ACAO: *` (simple GET; preflight is 403, so send no custom headers) | none | Not documented as a public API, no SLA (GitHub issue gsi-cyberjapan/gsimaps#29 asks, no answer found) | Point + title only |
| 2b | GSI reverse geocoder `mreversegeocoder.gsi.go.jp/.../LonLatToAddress` | **Live** | `ACAO: *` | none | Same as 2a | Returns `muniCd` (5-digit code) + 大字/町丁 name |
| 3a | zipcloud `zipcloud.ibsnet.co.jp/api/search?zipcode=` | **Live** | `ACAO: *` (also JSONP) | none | Private company (AIBISU), free, no warranty; no attribution clause; may throttle | Postcode to pref/city/town names (no coordinates) |
| 3b | Japan Post 郵便番号・デジタルアドレス API `api.da.pf.japanpost.jp` | No | **No ACAO** (preflight 200 without ACAO; Chrome blocked) | OAuth token from a free "for Biz" account (ゆうID) | Free; third-party provision needs a special agreement; registered server IPs (see 3b notes) | Postcode / digital address to address |
| 3c | Digital Agency ABR (address base registry) | No hosted API | n/a | none | ABR terms (digital.go.jp/policies/base_registry_address_tos) | Bulk CSV + self-hosted `abr-geocoder` only; no postcodes |
| 4a | J-SHIS `meshinfo` point API (Y2024) | **Live** | `ACAO: *`, preflight OK | none | NIED terms: attribution required; selling derived results needs contact | 250 m mesh values (T30_I55_PS etc.) |
| 4b | J-SHIS PSHM map tiles / WMS | Not found | n/a | n/a | n/a | Only the landslide-terrain WMS is documented (`/map/wms/landslide`, CORS `*`) |
| 5a | e-Stat API v3 `api.e-stat.go.jp/rest/3.0/app/json/...` | Technically live, recommend **Worker** | `ACAO: *` (even on the auth-error response) | appId, free e-Stat user registration | Fixed credit sentence required; appId may not be lent to others | Yes (tables, incl. 小地域 via `searchKind=2`; foreign-by-chome availability **unverified**) |
| 5b | e-Stat file downloads (census CSV, boundary zips) | No | **No ACAO**; Chrome blocked | none | e-Stat terms (CC BY compatible) | Bulk only |
| 6 | MLIT 不動産情報ライブラリ (reinfolib) API | No, **Worker only** | 401 without key, **no ACAO**, preflight 404; Chrome blocked. Manual itself says do not call from a browser | Free key, apply on the reinfolib API申請 page (reviewed, then issued by email) | Per-dataset commercial-use conditions; attribution per original source | Yes: prices (JSON), land prices + hazard/planning layers as GeoJSON/PBF tiles |
| 7 | GSI 地理院タイル raster + vector (`optimal_bvmap-v1`, `experimental_bvmap`) | **Live** | `ACAO: *` | none | Credit 「国土地理院」/「地理院タイル」 + link to tile list; no application for live use | Display only. Boundaries carry **no municipality code**, so they cannot be joined to stats |
| 8a | MLIT KSJ zips `nlftp.mlit.go.jp/ksj/gml/data/...` | No | **No ACAO**; Chrome blocked | none | KSJ terms, per-dataset | Bulk only |
| 8b | KSJ web API (`/ksj/api/1.0b/...`) | Gone | 404 | n/a | n/a | n/a |
| 8c | MLIT Data Platform (DPF) GraphQL | Not tested beyond 403 | 403 on GET and on keyless POST | Account + API key | DPF terms | A catalogue/search layer over other MLIT data, not a tile service |

---

## 2. Details and evidence

### 2.1 GSI hazard tiles (重ねるハザードマップ open data)

Source page: `https://disaportal.gsi.go.jp/hazardmapportal/hazardmap/copyright/opendata.html` ("URLからリアルタイムに読み込み、ウェブサイトやソフトウェア、アプリケーションに商用非商用問わずご利用いただけます"). WMTS capabilities: `.../copyright/metadata_light.xml` (TileMatrixSets `z2to17`, `z4to17`).

Base: `https://disaportaldata.gsi.go.jp/raster/<layer>/{z}/{x}/{y}.png`, 256 px PNG, Web Mercator, same scheme as 地理院タイル.

| Layer | `<layer>` | Zoom | Notes |
|---|---|---|---|
| Flood, max scale (L2), national + prefectural rivers merged | `01_flood_l2_shinsuishin_data` | 2-17 | Prefectural rivers only where the prefecture allowed distribution |
| Flood L2, national rivers only | `01_flood_l2_shinsuishin_kuni_data` | 2-17 | 448 rivers |
| Flood L2, prefectural rivers, per prefecture | `01_flood_l2_shinsuishin_pref_data/<pp>` | 2-17 | |
| Flood, planned scale (L1) | `01_flood_l1_shinsuishin_newlegend_data` (+ `_kuni_data`, `_pref_data/<pp>`) | 2-17 | |
| Flood duration (L2) | `01_flood_l2_keizoku_data` (+ `_kuni_data`, `_pref_data/<pp>`) | 2-17 | Osaka 寝屋川 basin withdrawn (data error notice 2025-10-03) |
| House collapse, overflow | `01_flood_l2_kaokutoukai_hanran_data` (+ `_kuni_data`) | 4-17 | |
| House collapse, bank erosion | `01_flood_l2_kaokutoukai_kagan_data` (+ `_kuni_data`) | 4-17 | |
| Inland (rain-water) flooding | `02_naisui_data` | 2-17 | Only 65 municipalities |
| Storm surge | `03_hightide_l2_shinsuishin_data` | 2-17 | 18 prefectures (we download nothing for this today) |
| Tsunami | `04_tsunami_newlegend_data` | 2-17 | 40 prefectures |
| Sediment warning zone: debris flow / steep slope / landslide | `05_dosekiryukeikaikuiki`, `05_kyukeishakeikaikuiki`, `05_jisuberikeikaikuiki` (also `..._data/<pp>`) | 2-17 | Built from KSJ 令和7年度 A33 (the same edition as our `A33-25`); served since 2026-08-06 |
| Avalanche danger spots | `05_nadarekikenkasyo` | 2-17 | Old (H22) data |

Evidence (curl, Origin `https://example.com`):

```
GET 01_flood_l2_shinsuishin_data/15/29072/12942.png -> 200 image/png 4312 B, access-control-allow-origin: *
GET 04_tsunami_newlegend_data/15/29072/12942.png   -> 404 application/json, access-control-allow-origin: *   (empty tile = 404)
GET 01_flood_l2_shinsuishin_data/18/.../...png      -> 404 (z18 not served; z17 = 200)
GET 05_kyukeishakeikaikuiki/14/14543/6471.png       -> 200, last-modified 2026-07-29, cache-control max-age=259200
```

Real browser test (Chrome, page origin `https://example.com`, `img.crossOrigin='anonymous'` then `getImageData`): flood, tsunami and steep-slope tiles all read back without a tainted-canvas error. Flood tile: 25,042 coloured px in exactly two colours (`255,216,192` and `247,245,169`).

**Pixel sampling is viable.** Decoded tiles use flat legend colours with no anti-aliasing for flood, duration, storm surge, tsunami and inland layers (3 to 7 distinct RGBA values per tile, all alpha 255 or 0). The sediment layers are anti-aliased (2,382 colours in one tile, mostly edge pixels with tiny alpha), so classify by nearest legend colour and ignore alpha < 128. Map colours to classes from the legend images on the open-data page. The class-to-colour table is **not yet transcribed or verified**.

Freshness vs our downloads: the integrated flood tiles are dated 2026-09-10, the national-river flood tiles 2025-08-20, and the sediment tiles 2026-07-29 (KSJ 2025 edition). That is the same vintage as `A31a-25`/`A33-25` or newer. Coverage is wider: the tiles include **national rivers** for display (this closes the display side of PLAN risk R2; the Sagami River near Chigasaki shows in `_kuni_data`), plus storm surge and inland flooding, which we do not download at all. Caveat: prefectural rivers appear only where each prefecture consented, so a missing colour does not mean "no risk" (the same gap exists in KSJ A31a).

Terms (copyright.html, 2024-12-09): PDL 1.0. Credit e.g. 「出典：ハザードマップポータルサイト」; if processed, add e.g. 「ハザードマップポータルサイトを加工して作成」, and do not present the result as if the government made it. Not usable for 宅建 重要事項説明. Sediment layers additionally say "agree to the KSJ terms and each prefecture's conditions" (6 prefectures' A33 is 条件付公開; see PLAN R5).

Rate limits: none published. `cache-control: max-age=259200` (3 days) on tiles.

### 2.2 GSI address search and reverse geocoding

```
GET https://msearch.gsi.go.jp/address-search/AddressSearch?q=茅ヶ崎市元町
 -> 200 application/json, ACAO *
 [{"geometry":{"coordinates":[139.408234,35.33231],"type":"Point"},"properties":{"addressCode":"","title":"神奈川県茅ヶ崎市元町"}}]
GET https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=35.330&lon=139.403
 -> 200, ACAO *, {"results":{"muniCd":"14207","lv01Nm":"新栄町"}}   (0.35 s)
OPTIONS (preflight) on msearch -> 403   (so only plain GETs with no custom headers work)
```

Query behaviour (tested): kanji addresses down to 番 work (`新宿区西新宿2-8-1` gives `西新宿二丁目８番`); place and facility names work (`茅ヶ崎駅` gives 6 hits, `富士山` gives 87). **Romaji (`chigasaki`) and postcodes (`2530044`, `253-0044`) return `[]`.** So it cannot replace the romaji search in `addr.json`.

Reverse geocoding returns the 5-digit municipality code, which is enough to jump the map to the right unit from a GPS point or a click.

Terms: not documented as a public API anywhere I found. These are the endpoints 地理院地図 itself uses; GSI content falls under PDL 1.0 with attribution. Treat as best-effort with no SLA. **Unverified** whether GSI objects to third-party use; GitHub issue gsi-cyberjapan/gsimaps#29 asked and no official answer was found.

### 2.3 Postcode lookup

**zipcloud** (live-callable):

```
GET https://zipcloud.ibsnet.co.jp/api/search?zipcode=2530044 -> 200, ACAO *, content-type text/plain
 {"results":[{"address1":"神奈川県","address2":"茅ヶ崎市","address3":"新栄町","prefcode":"14","zipcode":"2530044",...}],"status":200}
```

Also JSONP via `callback=`. Data says it is built from Japan Post's bulk file updated 2026-11-30. No coordinates, so chain it: postcode → zipcloud names → match against our name index (or GSI address search) to get a point. Terms: private company, no warranty, may stop or throttle at will, no attribution clause, and it forbids sites whose main purpose is re-offering the API. Fine as a convenience feature with a graceful fallback.

**Japan Post 郵便番号・デジタルアドレス API** (official, not browser-callable):

```
GET https://api.da.pf.japanpost.jp/api/v1/searchcode/2530044 -> 401 {"error_code":"401-9001-0001",...}, no ACAO
OPTIONS same URL -> 200 with no Access-Control-Allow-Origin  (Chrome: "blocked by CORS policy")
```

- Free. Needs a ゆうID, then a "郵便番号・デジタルアドレス for Biz" business account (`https://guide-biz.da.pf.japanpost.jp`). OAuth 2.0: a `token` scope issues a token, and `searchcode` / `addresszip` take it. Full spec, rate limits and terms are only visible after login.
- Official FAQ 791 says token errors come from a server IP that differs from the registered one, so **the calling server's IP must be registered** (a third-party write-up says up to 10 IPs). **Cloudflare Workers have no fixed egress IP**, so a plain Worker is likely not usable. You would need a fixed-IP host (paid on most platforms) or Cloudflare's dedicated egress (Enterprise). **Unverified** in detail, since the spec needs login.
- "Third-party provision" (offering it to other companies) needs a special agreement. A public postcode box on our own site is probably first-party use, but confirm in the logged-in terms.
- Recommendation: skip it. Use zipcloud live, or ship a precomputed postcode → town-code index (the KEN_ALL bulk file, about 120k rows, a few hundred KB gzipped split per prefecture; KEN_ALL URL not re-checked today).

**Digital Agency ABR**: no hosted geocoding API. The page offers the dataset site `https://dataset.address-br.digital.go.jp/` (bulk CSV) and the open-source `abr-geocoder` (CLI / self-hosted API, `github.com/digital-go-jp/abr-geocoder`). Its output has no postcode field. The old CKAN host `catalog.registries.digital.go.jp` no longer resolves in DNS. A system change in late January 2027 alters the 町字 CSV format and the geocoder API definition. Not a live option; it is the upstream of the geolonia file we already use.

### 2.4 J-SHIS

```
GET https://www.j-shis.bosai.go.jp/map/api/pshm/Y2024/AVR/TTL_MTTL/meshinfo.geojson?position=139.403,35.330&epsg=4326
 -> 200 application/json, Access-control-allow-origin: *
 {"type":"FeatureCollection","status":"Success","features":[{"properties":{"meshcode":"5239739231","T30_I55_PS":"0.592166","T30_I45_PS":"0.999216",...}, "geometry": <250 m mesh polygon>}]}
OPTIONS -> 200, ACAO *, allow-headers x-requested-with, max-age 86400
&attr=T30_I55_PS also accepted (smaller response).
```

Chrome fetch from `https://example.com` succeeded. So a click-to-inspect "earthquake probability here" can be fully live (one request per click). Per-chome or per-municipality colouring still needs the bulk 250 m CSV (PLAN 1.5): about 222k point calls are not reasonable.

Tiles: the J-SHIS map API list documents no PSHM tile or WMS. Only `http(s)://www.j-shis.bosai.go.jp/map/wms/landslide` (landslide-terrain distribution, WMS 1.1.1/1.3.0, `ACAO: *`) is documented. `/map/wms/pshm/Y2024/AVR/TTL_MTTL` answers 400 to standard WMS requests: undocumented, not usable.

Terms (j-shis agreement): state that the J-SHIS data is used; derived products can be distributed; **selling** results needs prior contact; do not redistribute the raw data unchanged. No API rate limit published. The Y2024 point API and the bulk file are the same model year (the PLAN checked 1,155 meshes, 0 mismatches).

### 2.5 e-Stat

API v3 (`https://api.e-stat.go.jp/rest/3.0/app/json/getStatsList|getMetaInfo|getStatsData`, also `/app/jsonp/...` with `callback`):

```
GET .../getStatsList?searchWord=x (no appId) -> 200, access-control-allow-origin: *, cache-control no-store
 {"GET_STATS_LIST":{"RESULT":{"STATUS":100,"ERROR_MSG":"認証に失敗しました。アプリケーションIDを確認して下さい。"...
OPTIONS -> 405 (so plain GET only; fine, the appId is a query parameter)
```

- Key: `appId`, free. Register an e-Stat user account, then issue the appId from My Page → API機能. Terms forbid lending or transferring the appId, and any appId in browser JS is public. **Put it in the Worker.**
- Required credit (exact): 「このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。」
- Limits: 100,000 cells per call by default, at most 100 codes per filter, and no high-volume bursts (terms art. 8).
- Small areas: `getStatsList` has `searchKind=2` = 小地域・地域メッシュ, so small-area tables are in the API. **Whether 2020 census Table 2 (foreign residents by 町丁・字) is one of them, and its statsDataId, is unverified** (it needs an appId). How to check: `getStatsList?appId=…&searchKind=2&statsCode=00200521&searchWord=外国人`, then `getMetaInfo`.
- Even if available, census 2020 is static until the 2025 census small-area release. Pulling it live gains no freshness and makes the boundary join harder.

File downloads (`/stat-search/file-download?...`, `/gis/statmap-search/data?...` boundary zips): `200` with **no ACAO**; Chrome: "blocked by CORS policy". Bulk only.

Boundaries via e-Stat: no WMS or vector-tile service found for 小地域 boundaries (jSTAT MAP is an app, not a tile API). **Not exhaustively verified.**

### 2.6 MLIT 不動産情報ライブラリ (reinfolib)

```
GET https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001?year=2024&quarter=1&area=14&city=14207
 -> 401 {"message":"Access denied due to missing subscription key..."}   (no ACAO)
GET .../XKT026?response_format=geojson&z=14&x=14536&y=6471 -> 401, no ACAO
OPTIONS (with ocp-apim-subscription-key) -> 404, no ACAO
Chrome: "Response to preflight request doesn't pass access control check"
```

- Key: free. Agree to the API terms and apply on the "API利用申請" page; after review a key arrives by email. Send it as header `Ocp-Apim-Subscription-Key`. The official manual says not to call from a browser (CORS). **Worker required.**
- Rate limit: none published. Heavy bursts on one key get throttled; space requests out.
- Endpoints (from the API manual):
  - Prices: `XIT001` transaction/contract prices (JSON by pref/city/quarter), `XIT002` city list, `XCT001` appraisal reports, `XPT001` price points (tiles), `XPT002` 地価公示/地価調査 points (tiles).
  - Hazard tiles (GeoJSON or PBF, z/x/y): `XKT016` 災害危険区域, `XKT020` large fill, `XKT021` 地すべり防止地区, `XKT022` 急傾斜地崩壊危険区域, `XKT025` liquefaction tendency, **`XKT026` flood L2, `XKT027` storm surge, `XKT028` tsunami, `XKT029` sediment warning zones, `XKT032` inland flooding**, `XGT001` evacuation sites, `XST001` disaster history.
  - Planning and other: `XKT001` 区域区分, `XKT002` 用途地域, `XKT003` 立地適正化, `XKT014` fire zones, `XKT023`/`XKT024` district plans, `XKT030` planned roads, `XKT031` DID, `XKT013` 250 m future population, `XKT015` station ridership, schools/facilities `XKT004`-`XKT011`, `XKT017`-`XKT019`.
- Zoom ranges per endpoint: not stated on the manual page. **Unverified without a key.**
- This is the one live source with **hazard polygons as vectors** (with attributes) rather than images. Through a Worker, the browser could intersect chome polygons with XKT026/028/029 tiles for exact exposure % in the current view. Commercial-use conditions differ per dataset (MLIT notes: e.g. station ridership became fully commercial-OK in 2024-07); check each layer.

### 2.7 GSI 地理院タイル (basemap, DEM, vector)

```
GET cyberjapandata.gsi.go.jp/xyz/std/15/29072/12942.png  -> 200 image/png, ACAO *, last-modified 2026-07-23
GET .../xyz/pale/14/14536/6471.png                      -> 200, ACAO *, last-modified 2026-11-30
GET .../xyz/seamlessphoto/14/14536/6471.jpg             -> 200, ACAO *
GET .../xyz/dem_png/14/14536/6471.png                   -> 200, ACAO *   (elevation encoded in RGB; canvas read-back OK in Chrome)
GET .../xyz/optimal_bvmap-v1/14/14536/6471.pbf          -> 200, ACAO *, 60 KB (z17 -> 404; max z16)
GET .../xyz/experimental_bvmap/14/14536/6471.pbf        -> 200, ACAO *, application/vnd.mapbox-vector-tile, last-modified 2026-11-19
```

Decoded `optimal_bvmap-v1` layers: `AdmArea`, `AdmBdry`, `Anno`, `BldA`, `Cntr`, `Cstline`, `RailCL`, `RdCL`, `RvrCL`, `WA`, and more. **`AdmBdry`/`AdmArea` features carry only `vt_code` (e.g. 1212, 1103) and no municipality code or name**, so they cannot drive a choropleth or be joined to MIC/census. `RailCL` has `vt_rtcode` (JR / 側線 …) but no line name; station and line names are in `Anno` as label text. Fine for a basemap with rail and borders; not a replacement for `munis.json`, chome TopoJSON or N02 station data.

`dem_png` gives a free live elevation source (deck.gl `TerrainLayer`) if the 3D view wants real terrain.

Terms (maps.gsi.go.jp/development/ichiran.html): live use in websites and apps needs no application, only credit 「国土地理院」 or 「地理院タイル」 with a link to the tile list page. Some tiles need extra credits (e.g. GEBCO, satellite imagery). No rate limit published. Do not bulk-prefetch tiles (general GSI guidance; **not re-read today**).

### 2.8 MLIT KSJ / DPF

- KSJ zips: `200 application/zip` but **no ACAO**, Chrome blocked. They are also far too large for runtime use (tens to hundreds of MB). Bulk only.
- The old KSJ web API (`/ksj/api/1.0b/index.php/app/getKSJSummary.xml?appId=ksjapibeta1…`) now returns 404.
- MLIT Data Platform (`data-platform.mlit.go.jp/api/v1/`, GraphQL): 403 without credentials on GET and keyless POST. It needs an account and API key (2023 release notes), and an MCP server launched 2025-11. It is a cross-dataset search layer, not a map-tile service; not useful for live layers here. **Not tested with a key.**

---

## 3. Recommended architecture

```
Browser (static site, deck.gl)
 ├─ LIVE, direct ────────────────────────────────────────────────────────────
 │   GSI basemap raster/vector tiles, dem_png terrain        (display)
 │   GSI hazard raster tiles, all layers incl. national rivers, storm surge, inland   (display)
 │   GSI msearch place search (kanji) + reverse geocoder (click → muniCd)
 │   J-SHIS meshinfo for a clicked point
 │   zipcloud postcode → names (then match locally)
 ├─ via ONE Cloudflare Worker  /api/* (free plan; Cache API; no Workers AI) ─────
 │   /api/reinfolib/<XKT…|XPT…|XIT…>   adds Ocp-Apim-Subscription-Key, adds CORS, caches tiles ~1 day
 │   /api/estat/<method>               adds appId, caches responses (stats change at most yearly)
 │   (Japan Post API: not via Worker; it needs a fixed egress IP)
 └─ PRECOMPUTED static files (still hosted) ─────────────────────────────────
     japan.json / munis.json / p/<pp>/pref.json   boundaries joined to MIC, census, ISA, J-SHIS
     c/<code>.topo.json                           chome geometry + census foreign counts
     p/<pp>/hazard.json                           exposure % per chome/oaza/unit
     p/<pp>/addr.json                             romaji/kana search index
```

Why each lands where it does:

1. **Pure live calls:** every hazard *display* layer. This removes the biggest planned payload (PLAN 2.3: "hazard display tiles ... 200-500 MB") and the `data/hz/*` tiles entirely, and it adds national rivers, storm surge and inland flooding for free. The same goes for the basemap, rail lines and terrain, kanji place search, click-to-municipality, click-to-earthquake-probability, and postcode-to-name.
2. **Thin Worker:** reinfolib (secret key in a header, no CORS) and e-Stat (CORS works, but the appId must not be exposed or lent; the Worker also lets us cache and stay polite). Store keys as Worker secrets (`wrangler secret put`). The Worker should allow only our origin and only listed endpoint IDs, so it is not an open proxy.
3. **Must stay precomputed:**
   - **Boundaries joined to statistics.** No live service serves census 小地域 or municipality polygons *with codes*. GSI vector boundaries have no codes; e-Stat and KSJ boundary files have no CORS and are large zips. Census 2020 is also static, so there is nothing to gain from live calls.
   - **MIC / ISA resident series:** Excel files only, no API with CORS. (e-Stat may expose MIC tables via the API; not checked, low value.)
   - **Exposure % per area for the choropleth and rankings.** Doing this client-side from hazard PNGs is possible for *one municipality in view* but not for colouring all 1,892 units or 220k chome: at z15 (about 3.9 m/px) a 100 km² municipality covers about 100 tiles per layer, so about 600 requests for six layers. Keep `hazard_pref.py` for the stored numbers. Use live pixel sampling only for "this chome / this point" detail, and optionally as a cross-check.
   - **Romaji / kana address search:** GSI search is kanji only.
   - **Nationwide J-SHIS colouring:** keep the bulk 250 m CSV lookup.

Optional upgrade path for exposure: once a reinfolib key exists, test whether `XKT026`/`XKT028`/`XKT029` vector tiles carry depth classes. If so, the precompute could read them instead of the KSJ zips, and on-screen exposure could use exact polygon intersection instead of pixel counts.

Attribution block the site would need (live layers): 「出典：ハザードマップポータルサイト」(+「を加工して作成」where we compute exposure), 「地理院タイル」 with link, J-SHIS (NIED), the e-Stat sentence above, 「不動産情報ライブラリ（国土交通省）」 with per-dataset sources, and zipcloud (no clause, credit as courtesy). Per the owner's analytics rule, the privacy policy must also disclose these third-party requests: map tile and API calls send the visitor's IP and viewport to GSI, NIED and zipcloud.

---

## 4. Keys the owner would need (none obtained)

| Key | Where | Cost | Needed for |
|---|---|---|---|
| e-Stat appId | e-Stat user registration → My Page → API機能 (アプリケーションID発行) | Free | Worker `/api/estat` |
| reinfolib API key | reinfolib "API利用申請" form (agree to the terms; reviewed, emailed) | Free | Worker `/api/reinfolib` |
| Japan Post API | ゆうID + "for Biz" account, register system + server IPs | Free, but needs a fixed-IP server | Not recommended |

## 5. Not verified

- The class-to-colour table for each hazard tile layer (the legend images were not transcribed).
- Whether census 2020 foreign-by-chome is queryable through the e-Stat API (needs an appId).
- reinfolib zoom ranges, attribute fields and per-layer commercial terms (need a key; terms page URL returned 404 to the fetcher).
- Japan Post API rate limits, the IP allow-list details and full terms (behind login).
- GSI's position on third-party use of `msearch` / `mreversegeocoder`.
- GSI guidance on tile prefetching and heavy access (not re-read today).
- The current Japan Post KEN_ALL download URL (the old `.../dl/utf/zip/utf_ken_all.zip` returned 404).
- e-Stat boundary WMS or vector tiles: none found, search not exhaustive.
