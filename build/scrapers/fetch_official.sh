#!/bin/zsh
# Re-download the official inputs for build/housing.py into raw/housing/ (run from repo root).
# All of these are free, no account needed.
set -e
R=raw/housing

# 1. MLIT 不動産情報ライブラリ: 取引価格 + 成約価格, Kanagawa (14), all kinds, 2021Q3-2026Q2.
#    This is the request the realEstatePrices search page's 「ダウンロード」 button makes. The
#    subscription key is the public one baked into that page's JavaScript (not a personal API key);
#    if it changes, read it from the site's /_next/static/chunks/*.js ("Ocp-Apim-Subscription-Key").
#    Season ids: YYYYQ (e.g. 20213 = 2021 Q3); move the window forward when MLIT adds a quarter.
mkdir -p $R/reinfolib/x
KEY=6da659233e9c4d3b9daaedfb22c750d9
curl -sS -m 300 -H "Ocp-Apim-Subscription-Key: $KEY" \
  "https://www.reinfolib.mlit.go.jp/in-api/api-aur/aur/csv/transactionPrices?language=ja&areaCondition=address&prefecture=14&transactionPrice=true&closedPrice=true&kind=all&seasonFrom=20213&seasonTo=20262" \
  -o $R/reinfolib/resp_pref14.json
URL=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" $R/reinfolib/resp_pref14.json)
curl -sS -m 300 "$URL" -o $R/reinfolib/kanagawa_20213_20262.zip
(cd $R/reinfolib/x && unzip -o ../kanagawa_20213_20262.zip)

# 2. 国土数値情報 地価公示 (L01) and 都道府県地価調査 (L02), 2026, Kanagawa.
mkdir -p $R/ksj
for n in L01-26 L02-26; do
  t=${n%%-*}; sleep 2
  curl -sS -o $R/ksj/${n}_14_GML.zip https://nlftp.mlit.go.jp/ksj/gml/data/$t/$n/${n}_14_GML.zip
  mkdir -p $R/ksj/$n && (cd $R/ksj/$n && unzip -o ../${n}_14_GML.zip)
done

# 3. e-Stat 令和5年住宅・土地統計調査 基本集計 (toukei 00200522), Excel files.
mkdir -p $R/estat_hls2023
for id in 000040210048:t113 000040210046:t112-2 000040210047:t112-3 000040210062:t122-4; do
  sleep 2
  curl -sS -L "https://www.e-stat.go.jp/stat-search/file-download?statInfId=${id%%:*}&fileKind=0" -o "$R/estat_hls2023/${id##*:}_${id%%:*}.xlsx"
done

# 4. MLIT 不動産価格指数（住宅）, monthly, all regions (file is replaced in place each release;
#    if the id changes, take the 「不動産価格指数（住宅）」 Excel link from
#    https://www.mlit.go.jp/totikensangyo/totikensangyo_tk5_000085.html).
mkdir -p $R/mlit_ppi
curl -sS https://www.mlit.go.jp/totikensangyo/content/001473668.xlsx -o $R/mlit_ppi/ppi_residential.xlsx

# 5. (non-official) CHINTAI 家賃相場, all prefectures: python3 -I archive/market-rent/chintai_rent.py   (~564 requests)
# 6. (non-official) SUUMO 家賃相場: python3 -I archive/market-rent/suumo_soba.py   (~30 min at 3 s/page)
