# Shonan Living Map on Cloudflare

Live: https://japan-resident-map.perez-jg22.workers.dev

One Worker (`japan-resident-map`; renamed from `shonan-living-map` on 2026-12-07, which now only redirects here) with Workers Static Assets. `site/` stays the source of truth and keeps working as the Claude artifact; `build.mjs` copies and patches it into `dist/`.

```
npm run deploy        # node build.mjs && wrangler deploy  (wrangler 4.x under nvm node 24)
node build.mjs --with-hz   # also ship site/data/hz/* as a fallback if the live GSI tiles fail
```

Rebuild + deploy after any change in `site/` (data or page). Data files get content-hashed names
(`/data/chome.<hash>.json`, cached for a year), so new data shows up on the next page load.
If `site/index.html` changes where a patch anchors, the build stops and names the anchor.

## Config (one spot: `wrangler.jsonc` → `vars`)

| Var | Meaning |
|---|---|
| `MARKET_RENT_ENABLED` | `"true"`/`"false"`. Off = `/members/rent.json` returns 404 and the page hides the sign-in prompt and SUUMO/CHINTAI credits. Fastest switch: dashboard → Workers → japan-resident-map → Settings → Variables (applies on the next request, no rebuild), then mirror it in this file. |
| `CONSENT_BANNER` | `"false"` by default. `"true"` holds every tag until the visitor accepts (for EU/UK traffic). |
| `GA4_MEASUREMENT_ID`, `GOOGLE_ADS_ID`, `GOOGLE_ADS_SIGNUP_LABEL`, `META_PIXEL_ID`, `X_PIXEL_ID`, `X_SIGNUP_EVENT_ID`, `TIKTOK_PIXEL_ID` | Empty = tag not loaded. The page reads them from `/config.js`. |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | The Access app guarding `/members/*`. The Worker re-verifies the Access JWT. |

Events: virtual `page_view` on every drill-down; `sign_up_start` on the sign-in button; `sign_up` (Ads conversion, Meta/TikTok CompleteRegistration, X event) after a completed email sign-in.

## Members (Cloudflare Access, Zero Trust free plan)

Access app "Shonan Living Map members" protects `japan-resident-map.perez-jg22.workers.dev/members` (and everything under it), login method One-time PIN only, policy "everyone". Market rents (SUUMO `rentMarket` + CHINTAI Kanagawa rows) are bundled into the Worker from `.build/members-rent.json`; they are never public files.

## API proxy for keyed sources

Secrets: `wrangler secret put REINFOLIB_KEY` and `wrangler secret put ESTAT_APPID`. Without one, the route answers `503 {"error":"key not configured"}`.

- `GET /api/reinfolib/<ID>?<params>` → `https://www.reinfolib.mlit.go.jp/ex-api/external/<ID>` with `Ocp-Apim-Subscription-Key`. Allowed IDs: XIT001, XIT002, XCT001, XPT001, XPT002, XGT001, XST001, XKT001-XKT032 (not XKT012). Cached 1 day (XCT001: 7 days).
- `GET /api/estat/<method>?<params>` → e-Stat API v3 JSON with `appId` added (any client `appId`/`callback` is dropped). Methods: getStatsList, getMetaInfo, getStatsData, getDataCatalog. Cached 7 days. When used in the UI, show the required credit: 「このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。」

Guards: GET only, same-origin only (Origin / Sec-Fetch-Site / Referer), unknown IDs 404, query under 1 KB, 60 requests/min per IP (rate-limit binding), Cache API (checked working on workers.dev).
