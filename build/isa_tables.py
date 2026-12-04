"""Nationality names, residence-status groups and English status names shared by build.py and ../japan/build_pref.py."""

NAT_EN = {
 '中国':'China','ベトナム':'Vietnam','フィリピン':'Philippines','韓国':'South Korea','（朝鮮）':'Korea (Chosen)','ネパール':'Nepal',
 'インドネシア':'Indonesia','ミャンマー':'Myanmar','ブラジル':'Brazil','スリランカ':'Sri Lanka','インド':'India','米国':'United States',
 '台湾':'Taiwan','ペルー':'Peru','タイ':'Thailand','バングラデシュ':'Bangladesh','カンボジア':'Cambodia','パキスタン':'Pakistan',
 'モンゴル':'Mongolia','マレーシア':'Malaysia','シンガポール':'Singapore','ラオス':'Laos','イラン':'Iran','トルコ':'Turkey',
 'ウズベキスタン':'Uzbekistan','英国':'United Kingdom','フランス':'France','ドイツ':'Germany','イタリア':'Italy','スペイン':'Spain',
 'ロシア':'Russia','ウクライナ':'Ukraine','オランダ':'Netherlands','アイルランド':'Ireland','スウェーデン':'Sweden','ポーランド':'Poland',
 'スイス':'Switzerland','ベルギー':'Belgium','ルーマニア':'Romania','ポルトガル':'Portugal','フィンランド':'Finland','デンマーク':'Denmark',
 'ノルウェー':'Norway','オーストリア':'Austria','カナダ':'Canada','メキシコ':'Mexico','ボリビア':'Bolivia','アルゼンチン':'Argentina',
 'コロンビア':'Colombia','パラグアイ':'Paraguay','チリ':'Chile','オーストラリア':'Australia','ニュージーランド':'New Zealand',
 'ナイジェリア':'Nigeria','ガーナ':'Ghana','ケニア':'Kenya','エジプト':'Egypt','南アフリカ共和国':'South Africa','ウガンダ':'Uganda',
 'カメルーン':'Cameroon','無国籍':'Stateless','アフガニスタン':'Afghanistan','イスラエル':'Israel','サウジアラビア':'Saudi Arabia',
 'ブータン':'Bhutan','ジャマイカ':'Jamaica','ドミニカ共和国':'Dominican Rep.','チェコ':'Czechia','ハンガリー':'Hungary','ギリシャ':'Greece',
}
REGION = {'01':'Asia','02':'Europe','03':'Africa','04':'North America','05':'South America','06':'Oceania','07':'Stateless'}

# Residence status -> group. Order matters for display.
GROUPS = [
 ('perm', 'Permanent & long-term', ['永住者','特別永住者','定住者','永住者の配偶者等']),
 ('spouse', 'Spouse of Japanese', ['日本人の配偶者等']),
 ('pro', 'Professionals & business', ['教授','芸術','宗教','報道','高度専門職１号イ','高度専門職１号ロ','高度専門職１号ハ','高度専門職２号',
     '経営・管理','法律・会計業務','医療','研究','教育','技術・人文知識・国際業務','企業内転勤','興行']),
 ('skill', 'Skilled & care workers', ['技能','介護','特定技能１号','特定技能２号']),
 ('intern', 'Technical interns', ['技能実習１号イ','技能実習１号ロ','技能実習２号イ','技能実習２号ロ','技能実習３号イ','技能実習３号ロ','研修']),
 ('student', 'Students', ['留学','文化活動']),
 ('family', 'Family of visa holders', ['家族滞在']),
 ('other', 'Designated & other', ['特定活動']),
]
ST2G = {s: g for g, _, ss in GROUPS for s in ss}
STATUS_EN = {'技術・人文知識・国際業務':'Engineer / Specialist in Humanities / Intl. Services','経営・管理':'Business Manager',
 '高度専門職１号イ':'Highly Skilled Professional (1a)','高度専門職１号ロ':'Highly Skilled Professional (1b)','高度専門職１号ハ':'Highly Skilled Professional (1c)',
 '高度専門職２号':'Highly Skilled Professional (2)','企業内転勤':'Intra-company Transferee','教育':'Instructor','教授':'Professor','研究':'Researcher',
 '医療':'Medical Services','法律・会計業務':'Legal / Accounting','芸術':'Artist','宗教':'Religious Activities','報道':'Journalist','興行':'Entertainer',
 '永住者':'Permanent Resident','特別永住者':'Special Permanent Resident','定住者':'Long-term Resident','永住者の配偶者等':'Spouse of Permanent Resident',
 '日本人の配偶者等':'Spouse or Child of Japanese National','技能':'Skilled Labor','介護':'Nursing Care','特定技能１号':'Specified Skilled Worker (i)',
 '特定技能２号':'Specified Skilled Worker (ii)','留学':'Student','文化活動':'Cultural Activities','家族滞在':'Dependent','特定活動':'Designated Activities','研修':'Trainee'}
