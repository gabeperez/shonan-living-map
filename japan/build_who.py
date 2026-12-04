"""Who-to-map tables for the multi-select picker. Usage: python3 build_who.py

Source: ISA 31 Dec 2025, municipality x nationality x residence status (raw/isa/extracted/000040472266_all.csv),
the same table build_pref.py summarises. The map's p/<pp>.json keeps only each town's top 30 nationalities and a
nationality x status-group cross for its top 8, so selections such as Colombian or "Americans on a Business
Manager visa" need the full table. Every count here is a sum of ISA cells; nothing is estimated.

  web/w/japan.json   nationality and status index (names, region group, national count) + prefecture cells
  web/w/<pp>.json    municipality cells for one prefecture
  ../site/data/who14.json   index + Kanagawa municipality cells, for the Kanagawa page (site/)

Cells are flat arrays [nationality index, status index, count, ...] (indexes into nats and sts).

Region groups put nationalities, not people, into regions: Japan publishes nationality, not ethnicity. They follow
ISA's own region codes where those fit (Africa, Oceania; Europe minus the Central Asian states ISA files under it)
and split ISA's Asia and Americas into subregions; the members of each group are listed in the picker.
"""
import csv, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PROJ, 'build'))
from isa_tables import NAT_EN, GROUPS  # noqa: E402

SRC = os.path.join(PROJ, 'raw', 'isa', 'extracted', '000040472266_all.csv')
OUT = os.path.join(HERE, 'web', 'w')
SITE = os.path.join(PROJ, 'site', 'data', 'who14.json')

NAT_EN_MORE = {
 'シリア': 'Syria', 'ヨルダン': 'Jordan', 'アゼルバイジャン': 'Azerbaijan', 'アルメニア': 'Armenia', 'エストニア': 'Estonia',
 'カザフスタン': 'Kazakhstan', 'キルギス': 'Kyrgyzstan', 'セルビア': 'Serbia', 'ブルガリア': 'Bulgaria', 'ベラルーシ': 'Belarus',
 'リトアニア': 'Lithuania', 'エリトリア': 'Eritrea', 'ギニア': 'Guinea', 'ザンビア': 'Zambia', 'ジンバブエ': 'Zimbabwe', 'スーダン': 'Sudan',
 'チュニジア': 'Tunisia', 'ベナン': 'Benin', 'マダガスカル': 'Madagascar', 'モロッコ': 'Morocco', 'キューバ': 'Cuba', 'グアテマラ': 'Guatemala',
 'コスタリカ': 'Costa Rica', 'エクアドル': 'Ecuador', 'フィジー': 'Fiji', 'イラク': 'Iraq', 'オマーン': 'Oman', 'ブルネイ': 'Brunei',
 'モルディブ': 'Maldives', 'クロアチア': 'Croatia', 'ジョージア': 'Georgia', 'スロベニア': 'Slovenia', 'トルクメニスタン': 'Turkmenistan',
 'ボスニア・ヘルツェゴビナ': 'Bosnia and Herzegovina', 'ルクセンブルク': 'Luxembourg', 'アンゴラ': 'Angola', 'エチオピア': 'Ethiopia',
 'コンゴ民主共和国': 'DR Congo', 'シエラレオネ': 'Sierra Leone', 'タンザニア': 'Tanzania', 'ナミビア': 'Namibia', 'ボツワナ': 'Botswana',
 'マラウイ': 'Malawi', 'マリ': 'Mali', '南スーダン共和国': 'South Sudan', 'モーリシャス': 'Mauritius', 'モザンビーク': 'Mozambique',
 'ルワンダ': 'Rwanda', 'エルサルバドル': 'El Salvador', 'トリニダード・トバゴ': 'Trinidad and Tobago', 'ニカラグア': 'Nicaragua',
 'ホンジュラス': 'Honduras', 'バヌアツ': 'Vanuatu', 'パプアニューギニア': 'Papua New Guinea', 'リベリア': 'Liberia', 'ハイチ': 'Haiti',
 'レバノン': 'Lebanon', 'セネガル': 'Senegal', 'ラトビア': 'Latvia', 'ジブチ': 'Djibouti', 'カーボベルデ': 'Cabo Verde', 'ガンビア': 'Gambia',
 'ブルキナファソ': 'Burkina Faso', 'バルバドス': 'Barbados', 'パレスチナ': 'Palestine', 'スロバキア': 'Slovakia', 'コートジボワール': "Côte d'Ivoire",
 'ベリーズ': 'Belize', 'アイスランド': 'Iceland', 'トンガ': 'Tonga', 'トーゴ': 'Togo', 'サモア': 'Samoa', '東ティモール': 'Timor-Leste',
 'ニジェール': 'Niger', 'ウルグアイ': 'Uruguay', 'ドミニカ': 'Dominica', 'パナマ': 'Panama', 'ベネズエラ': 'Venezuela',
 'アンティグア・バーブーダ': 'Antigua and Barbuda', 'マルタ': 'Malta', 'セントクリストファー・ネービス': 'Saint Kitts and Nevis', 'アルバニア': 'Albania',
 'アンドラ': 'Andorra', '北マケドニア': 'North Macedonia', 'レソト': 'Lesotho', 'アルジェリア': 'Algeria', 'アラブ首長国連邦': 'United Arab Emirates',
 'イエメン': 'Yemen', 'キプロス': 'Cyprus', 'コソボ共和国': 'Kosovo', 'モルドバ': 'Moldova', 'ソロモン': 'Solomon Islands',
 'マーシャル': 'Marshall Islands', 'キリバス': 'Kiribati', 'モーリタニア': 'Mauritania', 'クウェート': 'Kuwait', 'バハマ': 'Bahamas',
 'タジキスタン': 'Tajikistan', 'セントルシア': 'Saint Lucia', 'ソマリア': 'Somalia', 'リビア': 'Libya', 'ミクロネシア': 'Micronesia',
 'コンゴ共和国': 'Republic of the Congo', 'セーシェル': 'Seychelles', 'ガイアナ': 'Guyana', 'カタール': 'Qatar', 'バーレーン': 'Bahrain',
 'パラオ': 'Palau', 'ブルンジ': 'Burundi', '中央アフリカ': 'Central African Rep.', 'エスワティニ': 'Eswatini',
 'セントビンセント': 'Saint Vincent and the Grenadines', 'スリナム': 'Suriname', 'ガボン': 'Gabon', 'モンテネグロ': 'Montenegro',
 'ギニアビサウ': 'Guinea-Bissau', 'コモロ': 'Comoros', 'リヒテンシュタイン': 'Liechtenstein', 'グレナダ': 'Grenada', '赤道ギニア': 'Equatorial Guinea',
 'サンマリノ': 'San Marino', 'セルビア・モンテネグロ': 'Serbia and Montenegro (former)', 'サントメ・プリンシペ': 'São Tomé and Príncipe',
 'チャド': 'Chad', 'ナウル': 'Nauru', 'ツバル': 'Tuvalu', 'モナコ': 'Monaco', '不詳': 'Not stated',
}
EN = {**NAT_EN, **NAT_EN_MORE}

# region groups by nationality; ISA region codes decide Africa, Europe, Oceania and the Americas split
EAST = {'China', 'Taiwan', 'South Korea', 'Korea (Chosen)', 'Mongolia'}
SOUTHEAST = {'Vietnam', 'Philippines', 'Indonesia', 'Myanmar', 'Thailand', 'Cambodia', 'Malaysia', 'Singapore', 'Laos', 'Brunei', 'Timor-Leste'}
SOUTH = {'Nepal', 'Sri Lanka', 'India', 'Bangladesh', 'Pakistan', 'Bhutan', 'Maldives', 'Afghanistan'}
CENTRAL = {'Uzbekistan', 'Kazakhstan', 'Kyrgyzstan', 'Tajikistan', 'Turkmenistan'}
NORTHAM = {'United States', 'Canada'}


def region(en, isa_reg):
    if en in EAST: return 'east'
    if en in SOUTHEAST: return 'seasia'
    if en in SOUTH: return 'sasia'
    if en in CENTRAL: return 'central'
    if isa_reg == '01': return 'mideast'   # the rest of ISA's Asia: Iran, Turkey and the Arab states, Israel, Cyprus
    if isa_reg == '02': return 'europe'
    if isa_reg == '03': return 'africa'
    if isa_reg == '04': return 'namerica' if en in NORTHAM else 'latam'
    if isa_reg == '05': return 'latam'
    if isa_reg == '06': return 'oceania'
    return ''                               # stateless, not stated

# search aliases: demonyms and common short names
ALIAS = {
 'United States': 'USA US America American', 'United Kingdom': 'UK Britain British England English Scottish Welsh', 'China': 'Chinese',
 'Vietnam': 'Vietnamese Viet Nam', 'Philippines': 'Filipino Philippine Pilipinas', 'South Korea': 'Korea Korean', 'Korea (Chosen)': 'Korea Korean Chosen',
 'Nepal': 'Nepali Nepalese', 'Indonesia': 'Indonesian', 'Myanmar': 'Burma Burmese', 'Brazil': 'Brazilian Brasil', 'Sri Lanka': 'Sri Lankan',
 'India': 'Indian', 'Taiwan': 'Taiwanese', 'Peru': 'Peruvian', 'Thailand': 'Thai', 'Bangladesh': 'Bangladeshi', 'Cambodia': 'Cambodian Khmer',
 'Pakistan': 'Pakistani', 'Mongolia': 'Mongolian', 'Malaysia': 'Malaysian', 'Singapore': 'Singaporean', 'Laos': 'Lao Laotian', 'Iran': 'Iranian Persian',
 'Turkey': 'Turkish Türkiye', 'Uzbekistan': 'Uzbek', 'France': 'French', 'Germany': 'German', 'Italy': 'Italian', 'Spain': 'Spanish',
 'Russia': 'Russian', 'Ukraine': 'Ukrainian', 'Netherlands': 'Dutch Holland', 'Ireland': 'Irish', 'Sweden': 'Swedish Swede', 'Poland': 'Polish',
 'Switzerland': 'Swiss', 'Belgium': 'Belgian', 'Portugal': 'Portuguese', 'Canada': 'Canadian', 'Mexico': 'Mexican', 'Bolivia': 'Bolivian',
 'Argentina': 'Argentine Argentinian', 'Colombia': 'Colombian', 'Paraguay': 'Paraguayan', 'Chile': 'Chilean', 'Australia': 'Australian Aussie',
 'New Zealand': 'NZ Kiwi', 'Nigeria': 'Nigerian', 'Ghana': 'Ghanaian', 'Kenya': 'Kenyan', 'Egypt': 'Egyptian', 'South Africa': 'South African',
 'Ecuador': 'Ecuadorian', 'Venezuela': 'Venezuelan', 'Cuba': 'Cuban', 'Uruguay': 'Uruguayan', 'Jamaica': 'Jamaican', 'Dominican Rep.': 'Dominican Republic',
 'Israel': 'Israeli', 'Saudi Arabia': 'Saudi', 'Afghanistan': 'Afghan', 'Austria': 'Austrian', 'Finland': 'Finnish Finn', 'Denmark': 'Danish Dane',
 'Norway': 'Norwegian', 'Romania': 'Romanian', 'Greece': 'Greek', 'Hungary': 'Hungarian', 'Czechia': 'Czech', 'Kazakhstan': 'Kazakh',
 'Kyrgyzstan': 'Kyrgyz', 'Morocco': 'Moroccan', 'Syria': 'Syrian', 'Jordan': 'Jordanian', 'Iraq': 'Iraqi', 'Lebanon': 'Lebanese',
 'United Arab Emirates': 'UAE Emirati', 'Bhutan': 'Bhutanese', 'Maldives': 'Maldivian', 'Fiji': 'Fijian', 'Tonga': 'Tongan', 'Samoa': 'Samoan',
 'Cameroon': 'Cameroonian', 'Uganda': 'Ugandan', 'Ethiopia': 'Ethiopian', 'Tanzania': 'Tanzanian', 'Senegal': 'Senegalese',
 'Guatemala': 'Guatemalan', 'Costa Rica': 'Costa Rican', 'Panama': 'Panamanian', 'Honduras': 'Honduran', 'El Salvador': 'Salvadoran',
 'Nicaragua': 'Nicaraguan', 'Haiti': 'Haitian', 'Croatia': 'Croatian', 'Serbia': 'Serbian', 'Bulgaria': 'Bulgarian', 'Belarus': 'Belarusian',
 'Georgia': 'Georgian', 'Armenia': 'Armenian', 'Azerbaijan': 'Azerbaijani', 'Lithuania': 'Lithuanian', 'Latvia': 'Latvian', 'Estonia': 'Estonian',
 'Slovakia': 'Slovak', 'Slovenia': 'Slovenian', 'Iceland': 'Icelandic', 'Timor-Leste': 'East Timor Timorese', 'Brunei': 'Bruneian',
}

# residence statuses: sub-numbered ones (高度専門職, 技能実習) merge; group keys match the map's eight groups
STATUS = [
 ('perm', 'Permanent Resident', '永住者', ['永住者']),
 ('spperm', 'Special Permanent Resident', '特別永住者', ['特別永住者']),
 ('ltr', 'Long-term Resident', '定住者', ['定住者']),
 ('spouseperm', 'Spouse of Permanent Resident', '永住者の配偶者等', ['永住者の配偶者等']),
 ('spousejp', 'Spouse or Child of Japanese National', '日本人の配偶者等', ['日本人の配偶者等']),
 ('eng', 'Engineer / Humanities / Intl. Services', '技術・人文知識・国際業務', ['技術・人文知識・国際業務']),
 ('hsp', 'Highly Skilled Professional', '高度専門職', ['高度専門職１号イ', '高度専門職１号ロ', '高度専門職１号ハ', '高度専門職２号']),
 ('biz', 'Business Manager', '経営・管理', ['経営・管理']),
 ('ict', 'Intra-company Transferee', '企業内転勤', ['企業内転勤']),
 ('edu', 'Instructor', '教育', ['教育']),
 ('prof', 'Professor', '教授', ['教授']),
 ('research', 'Researcher', '研究', ['研究']),
 ('medical', 'Medical Services', '医療', ['医療']),
 ('legal', 'Legal / Accounting', '法律・会計業務', ['法律・会計業務']),
 ('artist', 'Artist', '芸術', ['芸術']),
 ('religious', 'Religious Activities', '宗教', ['宗教']),
 ('journalist', 'Journalist', '報道', ['報道']),
 ('entertainer', 'Entertainer', '興行', ['興行']),
 ('skilled', 'Skilled Labor', '技能', ['技能']),
 ('care', 'Nursing Care', '介護', ['介護']),
 ('ssw1', 'Specified Skilled Worker (i)', '特定技能１号', ['特定技能１号']),
 ('ssw2', 'Specified Skilled Worker (ii)', '特定技能２号', ['特定技能２号']),
 ('intern', 'Technical Intern Training', '技能実習', ['技能実習１号イ', '技能実習１号ロ', '技能実習２号イ', '技能実習２号ロ', '技能実習３号イ', '技能実習３号ロ']),
 ('trainee', 'Trainee', '研修', ['研修']),
 ('student', 'Student', '留学', ['留学']),
 ('cultural', 'Cultural Activities', '文化活動', ['文化活動']),
 ('dependent', 'Dependent', '家族滞在', ['家族滞在']),
 ('designated', 'Designated Activities', '特定活動', ['特定活動']),
 ('unstated', 'Status not stated', '不詳', ['不詳']),
]
ST_GROUP = {s: g for g, _, ss in GROUPS for s in ss}
RAW2ST = {raw: i for i, (_, _, _, raws) in enumerate(STATUS) for raw in raws}


def main():
    cells = {}      # municipality -> {(nat, st): n}
    natreg = {}
    for r in csv.DictReader(open(SRC, encoding='utf-8')):
        n = int(r['在留外国人数'])
        if n <= 0: continue
        natraw, straw = r['国籍・地域'], r['在留資格']
        reg, nat = (natraw.split('：', 1)[0][:2], natraw.split('：', 1)[1]) if '：' in natraw else ('', '不詳')
        st = straw.split('：', 1)[1] if '：' in straw else '不詳'
        if st not in RAW2ST: raise SystemExit(f'unknown status {straw!r}')
        if nat not in EN: raise SystemExit(f'no English name for {nat!r}')
        natreg[nat] = reg
        d = cells.setdefault(r['市区町村コード'], {})
        k = (nat, RAW2ST[st]); d[k] = d.get(k, 0) + n

    tot_nat, tot_st = {}, {}
    for d in cells.values():
        for (nat, si), n in d.items():
            tot_nat[nat] = tot_nat.get(nat, 0) + n; tot_st[si] = tot_st.get(si, 0) + n
    nats = sorted(tot_nat, key=lambda k: -tot_nat[k])
    ni = {k: i for i, k in enumerate(nats)}
    index = {
        'date': '2025-12-31',
        # [English, Japanese, region group, national count, search aliases]
        'nats': [[EN[k], k, region(EN[k], natreg[k]), tot_nat[k], ALIAS.get(EN[k], '')] for k in nats],
        # [key, English, Japanese, map group, national count]
        'sts': [[key, en, ja, ST_GROUP.get(raws[0], 'other'), tot_st.get(i, 0)] for i, (key, en, ja, raws) in enumerate(STATUS)],
    }

    def flat(d):
        return [x for (nat, si), n in sorted(d.items(), key=lambda kv: (ni[kv[0][0]], kv[0][1])) for x in (ni[nat], si, n)]

    pref = {}
    for c, d in cells.items():
        p = pref.setdefault(c[:2], {})
        for k, n in d.items(): p[k] = p.get(k, 0) + n

    os.makedirs(OUT, exist_ok=True)
    dump = lambda path, obj: open(path, 'w', encoding='utf-8').write(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
    dump(os.path.join(OUT, 'japan.json'), {**index, 'a': {pp: flat(d) for pp, d in sorted(pref.items())}})
    for pp in sorted(pref):
        dump(os.path.join(OUT, f'{pp}.json'), {'a': {c: flat(d) for c, d in sorted(cells.items()) if c[:2] == pp}})
    dump(SITE, {**index, 'a': {c: flat(d) for c, d in sorted(cells.items()) if c[:2] == '14'}})
    tot = sum(tot_nat.values())
    print(f'{len(nats)} nationalities, {len(STATUS)} statuses, {len(cells)} municipalities, {tot:,} people', file=sys.stderr)


if __name__ == '__main__':
    main()
