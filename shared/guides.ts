// Guides for open data that must be downloaded by hand. For data that cannot be fetched automatically (login or a questionnaire is required),
// each guide describes the steps from the distributor's entry page to handing the downloaded file to kazamap. Reading the downloaded file is left to the existing detection
// (Basic Map Information reader, GeoJSON zip, choosing from a list). Only the steps and licenses are here (no Plan defaults).
// The steps were checked by operating the distributors' screens in a browser (including the logged-in ones) and by opening the screens that need no login. Fix them when a screen changes.
// Any http(s) URL inside a sentence becomes a link on screen. English steps come later (until then the Japanese text is shown).

import type { ScenarioDef, ScenarioGroupDef, ScenarioGuideDef, ScenarioRegistrationDef } from "kazamap-plugin-api"

export const JP_GUIDE_SCENARIO_GROUPS: ScenarioGroupDef[] = [
    { id: "jp.gsi", label: { ja_JP: "国土地理院", en_US: "Geospatial Information Authority of Japan (GSI)" } },
    { id: "jp.maff", label: { ja_JP: "農林水産省", en_US: "Ministry of Agriculture, Forestry and Fisheries (MAFF)" } },
    { id: "jp.gic", label: { ja_JP: "G空間情報センター", en_US: "G-Spatial Information Center" } },
    { id: "jp.env", label: { ja_JP: "環境省", en_US: "Ministry of the Environment" } },
    { id: "jp.bodik", label: { ja_JP: "自治体のオープンデータ（BODIK）", en_US: "Municipal open data (BODIK)" } },
]

const ja = (text: string) => ({ ja_JP: text })

// ------------------------------------------------------------------ Geospatial Information Authority of Japan (GSI): Basic Map Information (basic items, digital elevation model)

const FGD_APP = "https://service.gsi.go.jp/kiban/app/"

/** User registration (public PDF on how to sign in as a new user: https://www.gsi.go.jp/common/000271123.pdf ). */
const FGD_REGISTRATION: ScenarioRegistrationDef = {
    url: "https://service-login.gsi.go.jp/regist/agreement",
    summary: { ja_JP: "はじめての方：利用者登録（無料・約 5 分）", en_US: "First time: sign up (free, about 5 minutes)" },
    steps: [
        ja(`${FGD_APP} の右上の「ログイン」→「新規登録」を押す（https://service-login.gsi.go.jp/regist/agreement ）`),
        ja("個人情報の取扱いを読み、「上記内容に同意します」にチェックを入れて「進む」"),
        ja("パスワードとメールアドレスを 2 回ずつ入れて「登録する」（ID は自分で決められない）"),
        ja("届いた「仮登録メール」の本登録の URL を、制限時間内に 1 回だけ開く（メールソフトによって URL の末尾の「==」が欠けるので、そのときは手でコピーしてアドレス欄に貼る）"),
        ja("届いた「本登録メール」の ID と、3 のパスワードでログインする"),
    ],
    notes: [
        ja("アカウントは申請から 366 日で削除されます（30 日前と前日にメールが届く。切れたら登録し直す）"),
        ja("令和 7 年 3 月 31 日までの「共通ログインシステム」の ID は使えません（登録し直す）"),
        ja("仮登録メールの URL が時間内に開けないと、同じアドレスで 24 時間登録できません"),
    ],
}

/** Downloading from the download list (the same for basic items and DEM). */
const FGD_DOWNLOAD_STEPS = [
    ja("ダウンロードリストの画面で、1 件ずつなら行の「ダウンロード」を押す。初回だけ「利用目的アンケート」が出る（任意。「送信 （ダウンロードページへ）」か「キャンセル」）。確認の「基盤地図情報をダウンロードします。よろしいですか？」で「OK」"),
    ja("まとめてなら「まとめてダウンロード」を押す。登録したメールアドレスに「基盤地図情報ダウンロードリンクのお知らせ」が届く（数分〜1 時間ほど）ので、そのリンクから zip をダウンロードする"),
]

const FGD_NOTES = [
    ja("アプリの中のブラウザでは、アンケートの後のダウンロードが始まらないことがあります。普段のブラウザ（Chrome など）で操作してください"),
    ja("まとめてダウンロードのリンクは 6 時間で切れます。リンクはほかの人に共有しないでください（URL から取り込むのにも使わない）"),
    ja("まとめてダウンロードは合計 2 GB までです（超えると 1 件ずつ）"),
]

/** Survey Act (copying and using basic survey results; https://www.gsi.go.jp/LAW/2930-index.html ). */
const FGD_SURVEY_ACT_NOTICE = ja(
    "基本測量成果です。位置座標のある成果品を不特定多数に出すとき（管内図・ハザードマップなど）や、標高から陰影を描くなど表記を実質的に変えるときは、"
    + "測量法第 29 条・第 30 条の複製・使用の承認が要る場合があります（手数料なし。迷ったら https://service.gsi.go.jp/onestop/navi/index/ ）。"
    + "申請が要らなくても出典は書きます（https://www.gsi.go.jp/LAW/2930-meizi.html ）",
)

const fgdScenario = (p: { id: string, title: ScenarioDef["title"], hint: ScenarioDef["hint"], what: string, guide: ScenarioGuideDef }): ScenarioDef => ({
    id: p.id,
    group: "jp.gsi",
    title: p.title,
    hint: p.hint,
    publisher: { ja_JP: "国土地理院", en_US: "GSI" },
    // Updated continuously (the creation date differs per mesh). The latest data is assumed to be downloaded.
    version: "随時更新",
    licenseClass: "open",
    license: "国土地理院コンテンツ利用規約（公共データ利用規約 第1.0版（PDL1.0）。CC BY 4.0 互換）。基本測量成果なので、測量法の複製・使用の承認が要る場合がある",
    attribution: `「基盤地図情報（${p.what}）」（国土地理院）（https://www.gsi.go.jp/kiban/ ）を加工して作成`,
    homepage: "https://www.gsi.go.jp/kiban/",
    guide: p.guide,
    registration: FGD_REGISTRATION,
    notices: [FGD_SURVEY_ACT_NOTICE],
})

const JP_FGD_GUIDES: ScenarioDef[] = [
    fgdScenario({
        id: "jp.gsi.fgd_basic",
        title: { ja_JP: "基盤地図情報（基本項目）", en_US: "Fundamental Geospatial Data (basic items)" },
        hint: {
            ja_JP: "建築物・道路縁・行政区画・等高線のもとになる基本項目（2 次メッシュごとの JPGIS（GML））。ログインが要るので自動では取れません。",
            en_US: "Buildings, road edges, boundaries and more (JPGIS GML per secondary mesh). Requires a login, so it cannot be fetched automatically.",
        },
        what: "基本項目",
        guide: {
            url: `${FGD_APP}map/?search=basic`,
            steps: [
                ja(`普段のブラウザで ${FGD_APP} を開き、右上の「ログイン」からログインする（検索は誰でもできるが、ダウンロードにはログインが要る）`),
                ja(`「基本項目」を押して地図の検索画面を開く（${FGD_APP}map/?search=basic ）`),
                ja("左の検索メニューで、「追加先」を「検索結果リストへ追加する」、「作成年月」を「最新データ」、「地物等」を「全項目」か「項目指定」（建物だけなら「建築物の外周線」）にする"),
                ja("「ダウンロードするファイルの単位」で「メッシュ単位」を選び、地図でメッシュをクリックする（Shift を押しながらドラッグで範囲。「都道府県・市区町村でメッシュを選択」からも選べる）。画面が狭いと「メッシュ番号を追加」が隠れるので、地図で選ぶのが確実"),
                ja("「検索」を押し、下の検索結果リストで行の「追加」（まとめてなら「選択をダウンロードリストに追加」）→「ダウンロードリストへ」（新しいタブで開く）"),
                ...FGD_DOWNLOAD_STEPS,
            ],
            file: ja("ダウンロードした zip をそのまま取り込みます（展開しなくてよい）。1 件ずつなら FG-GML-533946-11-20260701.zip のような名前、まとめてなら 20261008090542463-001.zip のような日時の番号の名前です。中の種類（建築物の面・外周線など）を選んで取り込めます"),
            notes: [
                ...FGD_NOTES,
                ja("1 つの種類が大きいと約 90 MB ごとのファイルに分かれますが、そのまま取り込めばまとめて読みます"),
                ja("2025 年 4 月以降のデータは JGD2024 で、kazamap は JGD2011（6668）として読みます"),
            ],
        },
    }),
    fgdScenario({
        id: "jp.gsi.fgd_dem",
        title: { ja_JP: "基盤地図情報（数値標高モデル）", en_US: "Fundamental Geospatial Data (DEM)" },
        hint: {
            ja_JP: "1 m・5 m・10 m の標高（JPGIS（GML））。ラスタとして取り込みます。ログインが要るので自動では取れません。",
            en_US: "1 m / 5 m / 10 m elevation (JPGIS GML), imported as a raster. Requires a login, so it cannot be fetched automatically.",
        },
        what: "数値標高モデル",
        guide: {
            url: `${FGD_APP}map/?search=dem`,
            steps: [
                ja(`普段のブラウザで ${FGD_APP} を開き、右上の「ログイン」からログインする`),
                ja(`「数値標高モデル」を押して地図の検索画面を開く（${FGD_APP}map/?search=dem ）`),
                ja("左の検索メニューで、「追加先」を「ダウンロードリストへ直接追加する」、「作成年月」を「最新データ」にし、「対象メッシュ」を選ぶ（1A は航空レーザの 1 m、5A は航空レーザ・5B / 5C は写真測量の 5 m、10A / 10B は等高線からの 10 m。細かいものほど整備された範囲が狭い）"),
                ja("「ダウンロードするファイルの単位」で「メッシュ単位」を選び、地図でメッシュをクリックする（Shift を押しながらドラッグで範囲）"),
                ja("「検索」を押す（ダウンロードリストに直接入る）→「ダウンロードリストへ」（新しいタブで開く）"),
                ...FGD_DOWNLOAD_STEPS,
            ],
            file: ja("ダウンロードした zip をそのまま取り込みます（展開しなくてよい）。1 件ずつなら FG-GML-533925-DEM5A-20250822.zip のような名前です。メッシュごとの標高をつないだラスタとして取り込みます"),
            notes: FGD_NOTES,
        },
    }),
]

// ------------------------------------------------------------------ Ministry of Agriculture, Forestry and Fisheries (MAFF): Fude Polygon

const JP_FUDE_GUIDE: ScenarioDef = {
    id: "jp.maff.fude",
    group: "jp.maff",
    title: { ja_JP: "筆ポリゴン（農地の区画）", en_US: "Farmland parcel polygons (Fude polygons)" },
    hint: {
        ja_JP: "全国の農地の区画（田・畑）。市区町村ごとの GeoJSON です。ダウンロードの前にアンケートが要るので自動では取れません。",
        en_US: "Farmland parcels across Japan (paddy / upland), GeoJSON per municipality. A survey is required before downloading, so it cannot be fetched automatically.",
    },
    publisher: { ja_JP: "農林水産省", en_US: "MAFF" },
    version: "2026",
    licenseClass: "open",
    license: "筆ポリゴンの利用規約（政府標準利用規約 第2.0版に準拠。CC BY 4.0 互換・商用可）",
    // Put in the date of use, as in the example in the terms (it follows "Attribution:" on screen).
    attribution: "「筆ポリゴンデータ（2026年度公開）」（農林水産省）（○年○月○日に利用）。○には利用した日を書く",
    homepage: "https://www.maff.go.jp/j/tokei/porigon/",
    guide: {
        url: "https://open.fude.maff.go.jp/",
        steps: [
            ja("普段のブラウザで https://open.fude.maff.go.jp/ を開き、下の「●筆ポリゴンのダウンロード」の「筆ポリゴンデータダウンロードページ (アンケート回答後、ダウンロードいただけます)」を押す"),
            ja("「筆ポリゴンの利用に関するアンケート」に答える（* は必須：所属・氏名・メールアドレス・ダウンロード予定地が含まれるエリア・利用環境・利用目的とその具体的な内容（200 字以内）・作付品目等の情報を紐づける予定の有無・利用規約とプライバシーポリシーへの同意）→「送信」"),
            ja("「データは正常に送信されました。」の下の「筆ポリゴンデータダウンロードページはこちら。」を押す（新しいタブで開く）"),
            ja("「公開年度」「都道府県」を選ぶ。都道府県まとめてなら「市区町村」は空のまま、市区町村ごとなら選んで「ダウンロード」"),
            ja("出てきたリンク（「東京都(13) 2026_13.zip」など）を押して zip をダウンロードする（リンクは押してから 30 分で切れる）"),
        ],
        file: ja("ダウンロードした zip（2026_13.zip など）をそのまま取り込みます。中は市区町村ごとの 2026_<市区町村コード>.json で、「一覧から選んで取り込む」にすると全部を 1 つのテーブルにまとめられます"),
        notes: [
            ja("ユーザー登録は要りませんが、アンケートで氏名とメールアドレスを答えます"),
            ja("ダウンロードページを直接開くと、アンケートの最初に戻されます。アプリの中のブラウザでは新しいタブが開かず先に進めないので、普段のブラウザで操作してください"),
            ja("都道府県単位の zip は大きく、途中で切れることがあります。切れたら市区町村単位でダウンロードしてください"),
            ja("座標は図形ごとに JGD2011（EPSG:6668）と書いてありますが、読み込みでは使われず 4326 として入ります（実用上同じ。ジオメトリの設定で 6668 にもできます）"),
            ja("公開サイトの地図の表示は区画の形を単純化していることがあり、ダウンロードしたデータと形が一部違います"),
            ja("eMAFF 農地ナビ（https://map.maff.go.jp/ ）からダウンロードしたものは別の規約で、営利目的に使えません。ここで案内しているのは筆ポリゴン公開サイトのものです"),
        ],
    },
    notices: [
        ja("データの性質（空中写真から手作業で作った区画・地目は目視の判読・筆界や権利関係を示すものではない・位置がずれ得る）を、最終利用者まで必ず伝えてください（筆ポリゴンの利用規約）"),
    ],
}

// ------------------------------------------------------------------ GSI: designated emergency evacuation sites and designated evacuation shelters

const HINAN_SITE = "https://hinanmap.gsi.go.jp/index.html"

const JP_HINAN_GUIDE: ScenarioDef = {
    id: "jp.gsi.hinanbasho",
    group: "jp.gsi",
    title: { ja_JP: "指定緊急避難場所・指定避難所", en_US: "Designated emergency evacuation sites and shelters" },
    hint: {
        ja_JP: "市町村が指定した指定緊急避難場所（災害の種類ごと）と指定避難所の点。全国・都道府県・市町村ごとの zip（CSV と GeoJSON）。「ご利用上の注意」への同意を画面で求めているので、自動では取りません。",
        en_US: "Points of designated emergency evacuation sites (per hazard type) and shelters, as zip files (CSV and GeoJSON) for the whole country, each prefecture or municipality. The site asks you to agree to its usage notes, so kazamap does not fetch it automatically.",
    },
    publisher: { ja_JP: "国土地理院", en_US: "GSI" },
    version: "随時更新",
    licenseClass: "open",
    license: "国土地理院コンテンツ利用規約（公共データ利用規約 第1.0版（PDL1.0）。CC BY 4.0 互換）と、ダウンロードサイトの「ご利用上の注意」",
    attribution: "「指定緊急避難場所データ」「指定避難所データ」（国土地理院）（https://www.gsi.go.jp/bousaichiri/hinanbasho.html ）を加工して作成",
    homepage: "https://www.gsi.go.jp/bousaichiri/hinanbasho.html",
    guide: {
        url: HINAN_SITE,
        steps: [
            ja(`${HINAN_SITE} を開き、「ご利用上の注意」を読んで「同意する」を押す`),
            ja("「指定緊急避難場所・指定避難所データ　都道府県・市町村別　ダウンロード一覧」の下の方の「データダウンロード」へ進む"),
            ja("全国か都道府県なら「全国分・都道府県別データ」の表、市町村なら「市町村別データ」の表（「都道府県で絞り込む」で絞れる）で、「指定緊急避難場所データ」か「指定避難所データ」の列の「ダウンロード」を押す"),
        ],
        file: ja("ダウンロードした zip をそのまま取り込みます（展開しなくてよい）。指定緊急避難場所は 13101_2.zip・13000_2.zip・mergeFromCity_2.zip（全国）、指定避難所は末尾が _1 の名前です。中の GeoJSON（点・属性名は日本語）を読みます"),
        notes: [
            ja("指定緊急避難場所と指定避難所は別のデータです。両方が要るときは 2 回ダウンロードして、別のテーブルに取り込んでください"),
            ja("指定緊急避難場所の「洪水」「地震」などの列は、対象の災害なら「1」、そうでなければ空です（文字列のまま入ります）"),
            ja("全国の GeoJSON は 80 MB を超えます。使う範囲が決まっていれば都道府県・市町村でダウンロードしてください"),
            ja("zip はボタンを押したときにブラウザの中で作られます。同じ URL を URL 取り込みに使うことはできません"),
        ],
    },
    notices: [
        ja("「ご利用上の注意」：市町村が登録した情報で、最新でない・載っていない施設がある（最新は当該市町村に確認する）／指定緊急避難場所と指定避難所は別のもので、指定緊急避難場所は災害の種類ごとに指定されている／随時更新される。"
            + "このデータを使った情報を第三者に提供するときは、これらが正確に伝わるようにしてください"),
    ],
}

// ------------------------------------------------------------------ GSI: Global Map Japan

// The zip with all layers (version 2.2, 9.2 MB) was inspected. It has a fixed URL without login, but the distribution host www1.gsi.go.jp does not support
// secure renegotiation (RFC 5746), so Node (OpenSSL 3) does not connect (browsers and curl can). Allowing legacy connections in safe_fetch is a security decision
// for the maintainer, so it is a guide instead of automatic fetching. If it is allowed, acquire and a Plan can be added to make it automatic.
const GM_PAGE = "https://www.gsi.go.jp/kankyochiri/gm_jpn.html"

const JP_GLOBALMAP_GUIDE: ScenarioDef = {
    id: "jp.gsi.globalmap",
    group: "jp.gsi",
    title: { ja_JP: "地球地図日本", en_US: "Global Map Japan" },
    hint: {
        ja_JP: "100 万分 1 相当の全国の地図データ（行政界・道路・鉄道・河川・海岸線・空港・港など 15 レイヤ。Shapefile）。小さく（zip で約 9 MB）、全国を引いた地図の下絵に向きます。属性はコードとローマ字の名前です。",
        en_US: "Nationwide map data at about 1:1,000,000 (15 Shapefile layers: boundaries, roads, railways, rivers, coastlines, airports, ports and so on). Small (about 9 MB zipped) and suited as a backdrop for country-wide maps. Attributes are codes and romanized names.",
    },
    publisher: { ja_JP: "国土地理院", en_US: "GSI" },
    version: "第 2.2 版（2016-03-31 公開）",
    licenseClass: "open",
    license: "国土地理院コンテンツ利用規約（公共データ利用規約 第1.0版（PDL1.0）。CC BY 4.0 互換）",
    attribution: `「地球地図日本」（国土地理院）（${GM_PAGE} ）を加工して作成`,
    homepage: GM_PAGE,
    guide: {
        url: GM_PAGE,
        steps: [
            ja(`${GM_PAGE} を開き、「地球地図日本ダウンロード」の表へ進む`),
            ja("「全レイヤ」の行の「第2.2版ベクタ（2016年公開）」の列の「Shape (ZIP, 9.2MB)」を押す（gm-jpn-all_u_2_2.zip がダウンロードされる）"),
        ],
        file: ja("ダウンロードした zip をそのまま取り込みます（展開しなくてよい）。中の 15 個の Shapefile が一覧に出るので（「一覧から選んで取り込む」）、使うレイヤを選びます。座標系はレイヤごとに自動で判定し、テーブル名はレイヤごとに別の名前になります（点・線・面と属性がレイヤごとに違います）：polbnda（行政界の面＝市区町村）・polbndl（行政界の線）・coastl（海岸線）・"
            + "roadl（道路）・raill（鉄道）・rstatp（鉄道駅）・airp（空港）・portp（港）・ferryl（航路）・riverl（河川）・inwatera（湖沼などの水面）・builtupa／builtupp（人口集中域の面／点）・miscl／miscp（ダムなどの線／点）"),
        notes: [
            ja("座標系は .prj から決まります：airp と roadl は JGD2000（SRID 4612）、ほかは ITRF94（SRID 8994。JGD2000 の基準で、緯度経度は同じ）。座標系の違うレイヤを 1 つのテーブルにまとめるときは「EPSG:4326 に変換して取り込む」を選びます"),
            ja("属性は地球地図仕様（Global Map Specifications）のコードです（f_code＝地物の種類など）。名前（nam）はローマ字で、不明は「UNK」、数の不明は -99999999 です"),
            ja("polbnda の adm_code は 5 桁の市区町村コードです（2015 年 1 月 1 日現在。pop は人口）。1 つの市区町村が島ごとに複数の行に分かれます"),
            ja("時点は境界・空港が 2015 年、道路・鉄道・鉄道駅が 2016 年、ほかは 2011 年公開の第 2 版のままです。新しい境界・路線が要るときは国土数値情報を使ってください"),
        ],
    },
}

// ------------------------------------------------------------------ GSI: GSI Maps drawing

const JP_SAKUZU_GUIDE: ScenarioDef = {
    id: "jp.gsi.sakuzu",
    group: "jp.gsi",
    title: { ja_JP: "地理院地図で描いた図形", en_US: "Shapes drawn on GSI Maps" },
    hint: {
        ja_JP: "地理院地図の「作図・ファイル」で自分で描いた点・線・面を GeoJSON か KML で保存して取り込みます（調査の範囲・計画の区域など）。",
        en_US: "Draw points, lines and polygons with the drawing tool of GSI Maps, save them as GeoJSON or KML, and import them (survey areas, planned zones and so on).",
    },
    publisher: { ja_JP: "国土地理院（地理院地図）", en_US: "GSI (GSI Maps)" },
    version: "（自分で描いたもの）",
    licenseClass: "open",
    license: "描いた図形は自分のもの。背景の地理院タイルをなぞって描いたときは、国土地理院コンテンツ利用規約の加工に当たる場合がある",
    attribution: "背景の地図をなぞって描いたときは「地理院タイル」（国土地理院）を加工して作成",
    homepage: "https://maps.gsi.go.jp/help/termsofuse.html",
    guide: {
        url: "https://maps.gsi.go.jp/",
        steps: [
            ja("https://maps.gsi.go.jp/ を開き、右上の「ツール」→「作図・ファイル」を押す"),
            ja("「作図・ファイル」の窓の上の列のボタン（点・円・線・面・TEXT など）で図形を描く。描いた図形は「新規作図情報」に入る"),
            ja("窓の左上の保存のボタン（「選択している情報をまとめてGISデータとして保存」）を押す"),
            ja("「ファイル形式を選択して下さい」で「GeoJSON形式」（か「KML形式」）を選び、「上記の内容で保存」を押す。ブラウザによってはボタンが「クリップボードにコピー」になるので、テキストエディタに貼って .geojson（か .kml）の名前で保存する"),
        ],
        file: ja("保存したファイル（gsi20261012093000.geojson のような日時の名前）をそのまま取り込みます"),
        notes: [
            ja("「TEXT」と「マーカー(円)」で描いたものは GeoJSON 形式でしか保存できません"),
            ja("保存されるのは「作図・ファイル」の一覧でチェックが入っている作図情報です"),
        ],
    },
}

// ------------------------------------------------------------------ G-Spatial Information Center (converted Registry Office Maps, forest plans, PLATEAU related datasets)

const GIC_DATASETS = "https://www.geospatial.jp/ckan/dataset/"

/** Downloading a resource from the G-Spatial Information Center (the same for each dataset). */
const GIC_DOWNLOAD_STEP = ja("データセットのページの「データとリソース」で、使うリソースの行の「ダウンロード」を押す（行の名前を押してリソースのページを開き、右上の「ダウンロード」でもよい）。G空間情報センターの外に置かれたものは「リンクへ移動」になる")

const JP_MOJ_GUIDE: ScenarioDef = {
    id: "jp.gic.moj_chizu",
    group: "jp.gic",
    title: { ja_JP: "登記所備付地図（G空間情報センターの変換版）", en_US: "Registry office maps (converted by G-Spatial Information Center)" },
    hint: {
        ja_JP: "法務省の登記所備付地図（地図 XML）を、G空間情報センターが市区町村ごとの GeoJSON・Shapefile に変換したもの（筆の面・地番）。公共座標の付いた図郭だけです。",
        en_US: "Parcel polygons with lot numbers from the Ministry of Justice registry office maps (Map XML), converted to GeoJSON / Shapefile per municipality by the G-Spatial Information Center. Only map sheets with public coordinates are included.",
    },
    publisher: { ja_JP: "法務省（変換：G空間情報センター）", en_US: "Ministry of Justice (converted by G-Spatial Information Center)" },
    version: "2026",
    licenseClass: "commercial_ok",
    license: "登記所備付地図データ利用規約（令和 5 年 1 月 23 日。政府標準利用規約 第2.0版に一部準拠・商用可・出典の表示が必要）。他の情報と照合して特定の個人を識別する行為は禁止",
    attribution: "「登記所備付データ○○市」（法務省）（データセットのページの URL）をもとにG空間情報センターにて変換処理して作成。○○には市区町村名を書く",
    homepage: "https://front.geospatial.jp/moj-chizu-xml-readme/",
    guide: {
        url: "https://front.geospatial.jp/moj-chizu-xml-readme/moj-chizu-shp-download/",
        steps: [
            ja("https://front.geospatial.jp/moj-chizu-xml-readme/moj-chizu-shp-download/ を開き、「変換済ダウンロードリンク一覧」で都道府県を開いて市区町村の名前を押す（データセットのページが開く）"),
            ja("「データとリソース」に年度ごとの 01101_札幌市中央区_公共座標12系_筆R_2026.geojson と .shp.zip が並んでいる。いちばん新しい年度の .geojson の行の「ダウンロード」を押す"),
        ],
        file: ja("ダウンロードした .geojson をそのまま取り込みます（座標は緯度経度）。.shp.zip は .prj に EPSG の番号が無い平面直角座標で、zip の中の名前も Shift_JIS なので、GeoJSON を勧めます"),
        notes: [
            ja("ログインは要りません"),
            ja("法務省から提供されたデータを機械的に変換したもので、座標系などの誤りが一部にあり、内容・品質は保証されません。公共座標の無い図郭（任意座標）は入っていません"),
            ja("市区町村によっては数十 MB あります（札幌市中央区の GeoJSON は約 45 MB）"),
        ],
    },
    notices: [
        ja("他の情報と照合して特定の個人を識別する行為は禁止されています（登記所備付地図データ利用規約）。地図証明書の代わりにはなりません"),
    ],
}

const JP_FOREST_GUIDE: ScenarioDef = {
    id: "jp.gic.forest_plan",
    group: "jp.gic",
    title: { ja_JP: "森林計画図（都道府県）", en_US: "Forest planning maps (prefectures)" },
    hint: {
        ja_JP: "都道府県が G空間情報センターで公開している森林計画図（林班・小班）。形式とライセンスは都道府県ごとに違います（13 件。2026-10-12 時点）。",
        en_US: "Forest planning maps (compartments / sub-compartments) published by prefectures on the G-Spatial Information Center. Format and license differ by prefecture (13 datasets as of 2026-10-12).",
    },
    publisher: { ja_JP: "各都道府県", en_US: "Each prefecture" },
    version: "都道府県ごと",
    licenseClass: "partial",
    license: "データセットごとに違う（例：鳥取・徳島は公共データ利用規約・政府標準利用規約、富山・群馬は CC BY、岩手・鹿児島・大分は独自の規約、長野は GFDL）。データセットのページの「ライセンス」と添付の規約で確認する",
    attribution: "データセットごとの規約にある出典の書き方に従う",
    homepage: `${GIC_DATASETS}?q=%E6%A3%AE%E6%9E%97%E8%A8%88%E7%94%BB%E5%9B%B3`,
    guide: {
        url: `${GIC_DATASETS}?q=%E6%A3%AE%E6%9E%97%E8%A8%88%E7%94%BB%E5%9B%B3`,
        steps: [
            ja(`${GIC_DATASETS}?q=%E6%A3%AE%E6%9E%97%E8%A8%88%E7%94%BB%E5%9B%B3 （「森林計画図」で検索した一覧）を開き、都道府県のデータセットを選ぶ`),
            ja("右の「ライセンス」と説明文・添付の規約で、使い方が条件に合うかを確認する"),
            GIC_DOWNLOAD_STEP,
        ],
        file: ja("ダウンロードしたファイル（Shapefile の zip・GPKG など）をそのまま取り込みます。zip の中にファイルが複数あるときは「一覧から選んで取り込む」でまとめられます。PDF の版（図面）は取り込めません"),
        notes: [
            ja("Shapefile に .cpg が無いものは、属性の文字コードをプレビューで確認してください（Shift_JIS が多い）"),
            ja("長野県のものは GFDL です。加工したものを配るときは同じライセンスで出す義務があります"),
        ],
    },
    notices: [
        ja("小班は所有者の単位で区切られているので、他のデータと照合すると個人の特定につながることがあります。公開・提供するときは注意してください"),
    ],
}

const PLATEAU_PORTAL = "https://front.geospatial.jp/plateau_portal_site/"
const PLATEAU_GIS_CONVERTER = "https://github.com/Project-PLATEAU/PLATEAU-GIS-Converter/releases"

/** Common to PLATEAU datasets (distributor, license, attribution, and the Survey Act notice). */
const PLATEAU_COMMON = {
    group: "jp.gic",
    publisher: { ja_JP: "国土交通省（著作権は各地方公共団体）", en_US: "MLIT (copyright: each local government)" },
    version: "都市・年度ごと",
    licenseClass: "open",
    license: "PLATEAU のサイトポリシー「3. 著作権について」（公共データ利用規約 第1.0版（PDL1.0）に準拠。CC BY 4.0 互換・商用可）。公共測量の成果なので測量法の注意がある",
    attribution: "「3D都市モデル（Project PLATEAU）○○市（○○年度）」（国土交通省）（データセットのページの URL）を加工して作成",
    homepage: "https://www.mlit.go.jp/plateau/site-policy/",
    notices: [
        ja("公共測量の測量成果を含みます。加工して公開するときなどは測量法の手続きが要る場合があります（https://www.mlit.go.jp/plateau/libraries/handbooks/ ）"),
    ],
} satisfies Partial<ScenarioDef>

/** Up to opening the dataset page for a city and fiscal year. */
const PLATEAU_OPEN_DATASET = ja(`${PLATEAU_PORTAL} を開き、地方・都道府県を開いて、地方公共団体名の右の年度の数字を押す（その年度のデータセットのページが開く）`)

const JP_PLATEAU_GUIDE: ScenarioDef = {
    ...PLATEAU_COMMON,
    id: "jp.gic.plateau_related",
    title: { ja_JP: "PLATEAU の関連データセット（避難施設・公園・緊急輸送道路など）", en_US: "PLATEAU related datasets (shelters, parks, emergency routes and more)" },
    hint: {
        ja_JP: "3D 都市モデル（PLATEAU）の都市ごとの「関連データセット」：避難施設・公園・ランドマーク・駅・鉄道・緊急輸送道路・行政界の GeoJSON。建物は「PLATEAU の建物」の案内へ。",
        en_US: "The per-city \"related datasets\" of PLATEAU (3D city models): GeoJSON of shelters, parks, landmarks, stations, railways, emergency routes and boundaries. For buildings, see \"PLATEAU buildings\".",
    },
    guide: {
        url: PLATEAU_PORTAL,
        steps: [
            PLATEAU_OPEN_DATASET,
            ja("「データとリソース」で、いちばん新しいバージョンの「関連データセット（v○）」の「ダウンロード」を押す"),
        ],
        file: ja("ダウンロードした zip（14382_hakone-machi_2020_related.zip など）をそのまま取り込みます。中は種類ごとの GeoJSON（…_shelter.geojson・…_park.geojson・…_emergency_route.geojson など）で、1 つを選ぶか、「一覧から選んで取り込む」で種類ごとのテーブルにできます"),
        notes: [
            ja("都市・年度によって入っている種類が違います"),
        ],
    },
}

// Buildings: kazamap does not read CityGML, so the data is converted to GeoJSON with PLATEAU GIS Converter and then handed over.
// Checked with the CLI of v0.1.14 on Hakone Town 2020: the minimum LOD gives one footprint face per building; the default LOD (maximum) is a solid including walls and cannot be used for extrusion;
// output is EPSG:4979; missing heights are -9999; GeoJSON is one table with nested attributes as JSON strings; GeoPackage keeps attributes in a separate table.
// The screen wording (input, folder selection, file format, detailed output settings, output LOD selection, minimum LOD) was checked in the GitHub app/src source (the screen itself was not checked).
const JP_PLATEAU_BLDG_GUIDE: ScenarioDef = {
    ...PLATEAU_COMMON,
    id: "jp.gic.plateau_bldg",
    title: { ja_JP: "PLATEAU の建物（3D 都市モデルの建築物の足元の形と属性）", en_US: "PLATEAU buildings (footprints and attributes of the 3D city model)" },
    hint: {
        ja_JP: "3D 都市モデル（PLATEAU）の建築物を、PLATEAU GIS Converter で GeoJSON にしてから取り込みます。建物ごとの足元の形と、高さ（measuredHeight）・階数・建物 ID などの属性が 1 つのテーブルになり、高さで立ち上げて（押し出して）表示できます。3D のデータ（CityGML・3D Tiles・MVT）はそのままでは取り込めません。",
        en_US: "Convert the buildings of the PLATEAU 3D city model to GeoJSON with PLATEAU GIS Converter, then import. Each building becomes one row with its footprint and attributes such as height (measuredHeight), storeys and building ID, and can be extruded by height on the map. 3D data (CityGML, 3D Tiles, MVT) cannot be imported as is.",
    },
    guide: {
        url: PLATEAU_PORTAL,
        steps: [
            PLATEAU_OPEN_DATASET,
            ja("「データとリソース」で、いちばん新しいバージョンの「CityGML（v○）」の「ダウンロード」を押す（都市によって数百 MB〜数 GB）"),
            ja("ダウンロードした zip を展開する。建物は udx/bldg/ の中の .gml"),
            ja(`PLATEAU GIS Converter（${PLATEAU_GIS_CONVERTER} 。無料・MIT ライセンス）を入れて開き、「入力」の「フォルダ選択」で udx/bldg を選ぶ`),
            ja("「設定」の「ファイル形式」を「GeoJSON」にし、「出力の詳細設定」の「出力LODの選択」を「最小LOD」にする"),
            ja("「出力」で保存先を選んで変換する"),
        ],
        file: ja("できた Building.geojson を取り込みます。建物ごとに 1 行のテーブルになります。高さは measuredHeight（m。分からない建物は -9999）、地上階数は storeysAboveGround（分からなければ 9999）です"),
        notes: [
            ja("出力 LOD は「最小LOD」にしてください（建物の足元の形が 1 つずつ出ます）。既定の「最大LOD」は壁の面まで入った立体になり、高さで立ち上げる表示に使えません"),
            ja("建物 ID・都市計画の区分・データの品質などの入れ子の属性は、JSON の文字列のまま列に入ります。どの属性が入っているかは都市・年度で違います（用途が無いことも）"),
            ja("大きな都市で GeoJSON が取り込みの上限（ファイルを選ぶ画面に出ている「上限」。既定は 1 GB）を超えるときは、形式を「GeoPackage」にして、建物（bldg:Building）を選んで取り込んでください。GeoPackage では入れ子の属性が別のテーブル（uro:BuildingIDAttribute など）に分かれるので、「一覧から選んで取り込む」でそれらも取り込み、建物の id と parentId で結び付けます"),
            ja("コマンドで変換するなら：nusamai --sink geojson --output <出力のフォルダ> -t use_lod=min_lod \"udx/bldg/*.gml\"（GIS Converter の Releases にある nusamai）"),
            ja("2020 年度のファイルジオデータベースは 7z なので、使うなら展開してから取り込みます"),
        ],
    },
    // Display names of columns (the bldg:Building columns of GeoJSON and GeoPackage; imported in camelCase as is).
    // A guide scenario has no Plan and the imported table gets no source scenario, so these are not shown on screen yet (written ahead).
    columnLabels: {
        id: ja("建物の識別子（gml:id）"),
        name: ja("名称"),
        class: ja("建物の分類"),
        usage: ja("用途"),
        measuredHeight: ja("計測高さ（m。不明は -9999）"),
        storeysAboveGround: ja("地上階数（不明は 9999）"),
        storeysBelowGround: ja("地下階数（不明は 9999）"),
        yearOfConstruction: ja("建築年"),
        creationDate: ja("データの作成日"),
        buildingIDAttribute: ja("建物 ID の属性（JSON）"),
        buildingDetailAttribute: ja("建物の詳細の属性（都市計画の区分など。JSON）"),
        buildingDataQualityAttribute: ja("データの品質の属性（JSON）"),
        buildingDisasterRiskAttribute: ja("災害リスクの属性（浸水など。JSON）"),
        type: ja("地物の型"),
    },
}

// ------------------------------------------------------------------ Ministry of the Environment: Vegetation Map

const VEG_SEARCH = "https://geoportal.env.go.jp/search?q=%E7%8F%BE%E5%AD%98%E6%A4%8D%E7%94%9F%E5%9B%B350000"

const JP_VEGETATION_GUIDE: ScenarioDef = {
    id: "jp.env.vegetation",
    group: "jp.env",
    title: { ja_JP: "1/50,000 現存植生図（都道府県）", en_US: "1:50,000 actual vegetation maps (prefectures)" },
    hint: {
        ja_JP: "自然環境保全基礎調査の現存植生図（1979〜1998 年度の調査・都道府県ごとの面）。環境ジオポータルから GeoJSON でダウンロードして取り込みます。",
        en_US: "Actual vegetation maps from the National Survey on the Natural Environment (surveyed 1979-1998, polygons per prefecture). Download GeoJSON from the Environmental Geoportal and import it.",
    },
    publisher: { ja_JP: "環境省 生物多様性センター", en_US: "Biodiversity Center of Japan, Ministry of the Environment" },
    version: "1979〜1998 年度の調査",
    licenseClass: "open",
    license: "生物多様性センター ウェブサイト利用規約（公共データ利用規約 第1.0版（PDL1.0）。CC BY 4.0 互換）",
    attribution: "「1/50,000現存植生図「○○県」GISデータ」（環境省生物多様性センター）を使用し、○○が作成・加工",
    homepage: "https://www.biodic.go.jp/kiso/vg/vg_kiso.html",
    guide: {
        url: VEG_SEARCH,
        steps: [
            ja(`${VEG_SEARCH} （環境ジオポータルで「現存植生図50000」を検索した一覧）を開き、「現存植生図50000 04宮城県」のような都道府県のデータセットを選ぶ`),
            ja("左の列の「ダウンロード」を押す（「ダウンロード オプション」が開く）"),
            ja("「GeoJSON」の「ダウンロード」を押す"),
        ],
        file: ja("ダウンロードした GeoJSON をそのまま取り込みます（座標は緯度経度）。シェープファイル・CSV は JGD2000（EPSG:4612）、ファイル ジオデータベースも取り込めます"),
        notes: [
            ja("「SHAPE_Length」「SHAPE_Area」は ArcGIS が付けた管理用の列で、植生図の成果ではありません"),
            ja("新しい現存植生図 2024（1/25,000 相当・8 ブロック）は G空間情報センター（https://www.geospatial.jp/ckan/dataset/biodic_veg2024 ）の GPKG（1 つ 420〜975 MB）を、そのまま取り込めます"),
        ],
    },
}

// ------------------------------------------------------------------ BODIK (catalog of local government open data)

const JP_BODIK_GUIDE: ScenarioDef = {
    id: "jp.bodik.ckan",
    group: "jp.bodik",
    title: { ja_JP: "自治体のオープンデータ（BODIK ODCS）", en_US: "Municipal open data (BODIK ODCS)" },
    hint: {
        ja_JP: "自治体がカタログサイトに置いた公共施設・避難所・AED などの CSV・Shapefile。緯度・経度の列がある CSV は点として取り込めます。",
        en_US: "CSV and Shapefiles of public facilities, shelters, AEDs and more published by municipalities. CSV files with latitude / longitude columns can be imported as points.",
    },
    publisher: { ja_JP: "各地方公共団体", en_US: "Each local government" },
    version: "データセットごと",
    licenseClass: "partial",
    license: "データセットごとに違う（CC BY 4.0 が多く、CC BY 2.1 JP なども残る）。データセットのページのライセンスで確認する",
    attribution: "データセットのライセンスにある出典の書き方に従う（例：「避難所」（鹿児島市）（データセットのページの URL）を加工して作成）",
    homepage: "https://data.bodik.jp/",
    guide: {
        url: "https://data.bodik.jp/",
        steps: [
            ja("https://data.bodik.jp/ を開き、「データ検索」・「人気のあるタグ」（位置情報など）・上の「データセット」から探す"),
            ja("データセットのページでライセンスを確認し、「データとリソース」のリソースの名前を押す"),
            ja("リソースのページの「ダウンロード」を押す（任意のフィードバックの窓が出ることがある）"),
        ],
        file: ja("ダウンロードした CSV・zip をそのまま取り込みます"),
        notes: [
            ja("CSV の文字コード（Shift_JIS・UTF-8）と、緯度・経度の列の順（「経度,緯度」のものがある）は自治体ごとに違います。取り込みの設定画面のプレビューで確認してください"),
            ja(".prj も .cpg も無い Shapefile があります（平面直角座標で系が分からないもの）。座標系はジオメトリの設定で指定してください"),
            ja("更新のたびにリソースが作り直され、URL（ファイル名の日付）が変わるものがあります。URL 取り込みの定期取り込みに使うと切れることがあります"),
            ja("自治体が独自に立てたカタログサイトもあります。手順はおおむね同じです（CKAN）"),
        ],
    },
    notices: [
        ja("地番図・地籍図は、登記所備付地図と同じく、他の情報と照合して個人の特定につながることがあります"),
    ],
}

export const JP_GUIDE_SCENARIOS: ScenarioDef[] = [
    ...JP_FGD_GUIDES, JP_HINAN_GUIDE, JP_GLOBALMAP_GUIDE, JP_SAKUZU_GUIDE, JP_FUDE_GUIDE,
    JP_MOJ_GUIDE, JP_FOREST_GUIDE, JP_PLATEAU_GUIDE, JP_PLATEAU_BLDG_GUIDE, JP_VEGETATION_GUIDE, JP_BODIK_GUIDE,
]
