#!/usr/bin/env bash
# Download the official source files the nationwide build needs, into japan/raw/.
# Polite by design: one request at a time, a pause between requests, skip files that already exist.
#
#   ./fetch_sources.sh census  [pp ...]   e-Stat 2020 Census small-area Table 2 (cp932 CSV)
#   ./fetch_sources.sh bound   [pp ...]   e-Stat 2020 small-area boundaries, one zip per prefecture
#   ./fetch_sources.sh n03     [pp ...]   MLIT N03 admin boundaries (2024-01-01 edition, matches build/)
#   ./fetch_sources.sh hazard  [pp ...]   MLIT A40 tsunami, A31a flood (pref + MLIT bureau files), A33 sediment
#   ./fetch_sources.sh n02                MLIT N02 railways + stations (nationwide, 2025 edition)
#   ./fetch_sources.sh jshis              J-SHIS 2024 PSHM, all-Japan 250 m mesh CSV (one 189 MB zip)
#   ./fetch_sources.sh mic                MIC resident register by municipality, total + foreign, 2014-2026
#   ./fetch_sources.sh isa                ISA municipality x nationality x status flat files (2023-12, 2024-06)
#   ./fetch_sources.sh census25 [pp ...]  e-Stat 2025 Census small-area Table 2 (h02_<pp>.csv, published 2026-12-01)
#   ./fetch_sources.sh n03_26  [pp ...]   MLIT N03 admin boundaries, 2026-01-01 edition (GeoJSON only is kept)
#   ./fetch_sources.sh land    [pp ...]   MLIT L01 地価公示 2026 + L02 都道府県地価調査 2026 (GeoJSON inside)
#   ./fetch_sources.sh hazard_bureaus [bb ...]  MLIT A31a-25 national-river files per regional bureau (81-89)
#   ./fetch_sources.sh pref    [pp ...]   census census25 bound n03_26 land hazard for each prefecture
#   ./fetch_sources.sh post               geolonia japanese-addresses latest.csv (pinned) -> ../raw/post/
#   ./fetch_sources.sh hls                2023 Housing and Land Survey tables -> ../raw/housing/estat_hls2023/
#
# With no prefecture list, all 47 are fetched. Every URL pattern below was checked on 2026-12-04 (see PLAN.md).
set -euo pipefail
cd "$(dirname "$0")"
RAW=raw
PAUSE=${PAUSE:-3}
ALL=$(seq -w 1 47)

get() {  # get <url> <dest>
  local url=$1 dest=$2
  if [[ -s $dest ]]; then echo "have  $dest"; return; fi
  mkdir -p "$(dirname "$dest")"
  echo "fetch $url"
  curl -sfL --retry 3 --retry-delay 10 -A 'shonan-foreign-map build (static research)' -o "$dest.part" "$url" \
    && mv "$dest.part" "$dest" || { echo "FAILED $url" >&2; rm -f "$dest.part"; }
  sleep "$PAUSE"
}

# e-Stat statInfId for Table 2 = 000032163094 + 15 * (pref - 1); all 47 read off the listing pages.
census() {
  for pp in "$@"; do
    local id; id=$(printf '%012d' $((32163094 + 15 * (10#$pp - 1))))
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=$id&fileKind=1" "$RAW/census/$pp.csv"
  done
}

bound() {
  for pp in "$@"; do
    local z=$RAW/bound/$pp.zip
    compgen -G "$RAW/bound/$pp/*.shp" >/dev/null && { echo "have  $RAW/bound/$pp"; continue; }
    get "https://www.e-stat.go.jp/gis/statmap-search/data?dlserveyId=A002005212020&code=$pp&coordSys=1&format=shape&downloadType=5&datum=2011" "$z"
    [[ -s $z ]] && unzip -o -q "$z" -d "$RAW/bound/$pp" && rm -f "$z"
  done
}

KSJ=https://nlftp.mlit.go.jp/ksj/gml/data
n03() {
  for pp in "$@"; do
    local z=$RAW/n03/zip/N03-20240101_${pp}_GML.zip
    get "$KSJ/N03/N03-2024/N03-20240101_${pp}_GML.zip" "$z"
    [[ -s $z ]] && unzip -o -q "$z" -d "$RAW/n03/$pp"
  done
}

# Newest A40 edition per prefecture (no single edition covers Japan). Landlocked 09 10 11 19 20 25 29 and
# Kagawa 37 (not distributed) have none.
a40_year() {
  case $1 in
    01|07|08|13|18|21|27|45) echo 23;; 03|04|23|33|43) echo 22;; 02) echo 21;; 14|16|46) echo 20;;
    12|28|31) echo 18;; 15|17) echo 17;; 32) echo 24;; 09|10|11|19|20|25|29|37) echo none;; *) echo 16;;
  esac
}
# Prefectures with no A31a-25 "_20" (other rivers) file.
NO_A31A_20=" 05 28 30 31 32 33 34 35 36 41 42 45 "
hazard() {
  for pp in "$@"; do
    local y; y=$(a40_year "$pp")
    [[ $y != none ]] && get "$KSJ/A40/A40-$y/A40-${y}_${pp}_GML.zip" "$RAW/hazard/A40-${y}_${pp}_GML.zip"
    get "$KSJ/A31a/A31a-25/A31a-25_${pp}_10_GEOJSON.zip" "$RAW/hazard/A31a-25_${pp}_10_GEOJSON.zip"
    [[ $NO_A31A_20 == *" $pp "* ]] || get "$KSJ/A31a/A31a-25/A31a-25_${pp}_20_GEOJSON.zip" "$RAW/hazard/A31a-25_${pp}_20_GEOJSON.zip"
    get "$KSJ/A33/A33-25/A33-25_${pp}_GEOJSON.zip" "$RAW/hazard/A33-25_${pp}_GEOJSON.zip"
  done
}
# National rivers (国管理河川) are published per MLIT regional bureau, codes 81-89, not per prefecture.
hazard_bureaus() {  # hazard_bureaus [bb ...]   (default: all nine)
  for b in ${@:-81 82 83 84 85 86 87 88 89}; do
    get "$KSJ/A31a/A31a-25/A31a-25_${b}_10_GEOJSON.zip" "$RAW/hazard/A31a-25_${b}_10_GEOJSON.zip"
  done
}

# 2025 Census Table 2: statInfId = 000040527785 + 16 * (pref - 14) (h02_<pp>.csv; checked on 13, 14, 15 by
# Content-Disposition, and every file's name is checked after download).
census25() {
  for pp in "$@"; do
    local id; id=$(printf '%012d' $((40527785 + 16 * (10#$pp - 14))))
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=$id&fileKind=1" "$RAW/census2025/$pp.csv"
  done
}

n03_26() {
  for pp in "$@"; do
    local z=$RAW/n03_26/zip/N03-20260101_${pp}_GML.zip
    compgen -G "$RAW/n03_26/$pp/*.geojson" >/dev/null && { echo "have  $RAW/n03_26/$pp"; continue; }
    get "$KSJ/N03/N03-2026/N03-20260101_${pp}_GML.zip" "$z"
    [[ -s $z ]] && unzip -o -q -j "$z" '*.geojson' -d "$RAW/n03_26/$pp" && rm -f "$z"
  done
}

land() {
  for pp in "$@"; do
    for L in L01 L02; do
      local z=$RAW/land/${L}-26_${pp}_GML.zip
      [[ -s $RAW/land/$pp/${L}-26_${pp}.geojson ]] && continue
      get "$KSJ/$L/${L}-26/${L}-26_${pp}_GML.zip" "$z"
      [[ -s $z ]] && unzip -o -q -j "$z" '*.geojson' -d "$RAW/land/$pp" && rm -f "$z"
    done
  done
}

n02() { get "$KSJ/N02/N02-25/N02-25_GML.zip" "$RAW/n02/N02-25_GML.zip"; }

jshis() {
  get "https://www.j-shis.bosai.go.jp/map/JSHIS2/data/P/Y2024/MAP/AVR/P-Y2024-MAP-AVR-TTL_MTTL.zip" \
      "$RAW/jshis/P-Y2024-MAP-AVR-TTL_MTTL.zip"
}
# Alternative: one zip per 1st-level mesh (~5 MB each), e.g. 5339:
#   https://www.j-shis.bosai.go.jp/map/JSHIS2/data/P/Y2024/MAP/AVR/TTL_MTTL/P-Y2024-MAP-AVR-TTL_MTTL-5339.zip

# MIC 住民基本台帳 municipal tables: year total japanese foreign (e-Stat statInfIds, fileKind=0).
# 2013 is as of 31 March; every later year is 1 January. 2013-2020 are .xls, 2021+ .xlsx.
MIC_IDS="
2014 000025711034 000025711264 000025711322
2015 000030438568 000030438569 000030438881
2016 000031430150 000031429257 000031429221
2017 000031598538 000031598571 000031598590
2018 000031736913 000031736917 000031736921
2019 000031843908 000031843912 000031843916
2020 000031971203 000031971232 000031971236
2021 000040306659 000040306687 000040306693
2022 000032224636 000032224640 000032224644
2023 000040306647 000040306666 000040306673
2024 000040306672 000040306677 000040306681
2025 000040306653 000040306660 000040306688
2026 000040479049 000040479053 000040479057"
mic() {
  while read -r y tot jp fo; do
    [[ -z $y ]] && continue
    local ext=xlsx; (( y <= 2020 )) && ext=xls
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=$tot&fileKind=0" "$RAW/mic/${y}_total.$ext"
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=$fo&fileKind=0" "$RAW/mic/${y}_foreign.$ext"
  done <<< "$MIC_IDS"
}

isa() {
  for id in 000040186957 000040228086; do
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=$id&fileKind=0" "$RAW/isa/$id.xlsx"
  done
}

# geolonia japanese-addresses (MIT; built from the Digital Agency address registry + MLIT location reference data).
# Pinned to the master commit of 2023-06-08 (the repo is no longer updated), checked by SHA-256.
POST_COMMIT=dcf2c3cc819206741368686f17e4092933ae7f69
POST_SHA=3edd04b15b787e2e0ae2fcaf3e8201346161048dc808e8f8ca5944d77d00a61b
post() {
  local dest=../raw/post/latest.csv
  get "https://raw.githubusercontent.com/geolonia/japanese-addresses/$POST_COMMIT/data/latest.csv" "$dest"
  echo "$POST_SHA  $dest" | shasum -a 256 -c - >/dev/null || { echo "FAILED post: checksum mismatch" >&2; rm -f "$dest"; return 1; }
}

# 総務省 令和5年住宅・土地統計調査 基本集計 (e-Stat toukei 00200522): the four tables build/rent_national.py reads
# (same ids as build/scrapers/fetch_official.sh step 3).
hls() {
  for id in 000040210048:t113 000040210046:t112-2 000040210047:t112-3 000040210062:t122-4; do
    get "https://www.e-stat.go.jp/stat-search/file-download?statInfId=${id%%:*}&fileKind=0" "../raw/housing/estat_hls2023/${id##*:}_${id%%:*}.xlsx"
  done
}

# Everything one prefecture's build reads (build_pref.py, hazard_nat.py, housing_nat.py), except the shared
# national files (jshis, mic, post, hazard_bureaus).
pref() {
  for pp in "$@"; do census "$pp"; census25 "$pp"; bound "$pp"; n03_26 "$pp"; land "$pp"; hazard "$pp"; done
}

cmd=${1:-}; shift || true
[[ $# -eq 0 && $cmd =~ ^(census|bound|n03|hazard|census25|n03_26|land|pref)$ ]] && set -- $ALL
case $cmd in
  census|bound|n03|hazard|hazard_bureaus|n02|jshis|mic|isa|census25|n03_26|land|post|hls|pref) "$cmd" "$@";;
  *) sed -n '2,24p' "$0"; exit 1;;
esac
