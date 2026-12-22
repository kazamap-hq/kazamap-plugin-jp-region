// Scenarios for open data from e-Stat statistical GIS (Statistics Bureau, Ministry of Internal Affairs and Communications):
// Population Census (Kokusei Chosa) 2020 small-area (town block, oaza) boundaries, and small-area statistics tables (CSV).
// Both are available at fixed-form URLs without login or key (the statistics API appId is not used).
//
// Behavior confirmed against the real service (boundaries: Ogasawara village 13421 and Tottori prefecture 31; statistics: 6 tables of Tottori):
// - The URL is decided by the query (no extension in the path), and the zip is built on every request (no Content-Length, no Range; the size is unknown until fetched).
//   code is a prefecture (2 digits) or a municipality (5 digits). Designated cities exist only as wards: the city code (01100, 14100, 22130, ...) gives a zip with empty boundaries
//   and a 404 for statistics (confirmed for Sapporo, Yokohama, Sakai and Hamamatsu). When a city is selected, fetching replaces it with its wards (expand).
// - Boundaries: r2ka<code>.shp at the zip root (no .cpg; LDID 0x13 = Shift_JIS; .prj is GCS_JGD_2011 with no EPSG number -> 6668).
//   A code that does not exist still returns 200 with an empty zip (the import ends with entry_not_found).
// - Statistics: tbl<table>C<code>.txt at the zip root (a CSV with extension .txt, Shift_JIS, 2 header rows: the first has item codes, the second has Japanese item names and its first 7 columns are empty).
//   "-" (no applicable value) and "X" (suppressed) appear instead of numbers; jp.estat_value turns them into empty. A code that does not exist gives 404.
// - Boundaries and statistics join on KEY_CODE (text; 9 and 11 digits are mixed and may have a leading 0). Statistics also have municipality totals (HYOSYO 1, 5 digits) and
//   sub-block totals (HYOSYO 3); boundaries have only HYOSYO 2 and 4. Boundaries have one row per detached part (the same KEY_CODE on several rows).
// - Boundaries are reference data (jp.census2020_small_area) and KEY_CODE is its code key (jp.census2020_small_area in code_keys.ts). A statistics table can get polygons
//   through "code -> boundary" (code_join): detached parts are merged into one row at join time, and municipality totals / sub-block totals that are not in the boundaries get
//   a polygon merging the rows that start with that key (the key's reference.prefix). A statistics table scenario adds polygons from the start when boundaries exist (geometryWithReference).
//
// SECURITY (SSRF): acquire.hosts is only www.e-stat.go.jp. Range values (prefectures from a fixed list; municipalities as 5-digit numbers that pass the code key jp.municipality)
// go into the code= query parameter of the URL (the core applies encodeURIComponent); the host and path are fixed in the template. When changing: keep the host list and the fixed template.
import type { ScenarioDef, ScenarioFileDef, ScenarioGroupDef, ScenarioScopeDef } from "kazamap-plugin-api"
import { PREF_SCOPE } from "./scenarios"

export const JP_ESTAT_SCENARIO_GROUPS: ScenarioGroupDef[] = [
    { id: "jp.estat", label: { ja_JP: "e-Stat 統計 GIS（総務省統計局）", en_US: "e-Stat statistical GIS (Statistics Bureau of Japan)" } },
]

const ESTAT_HOST = "www.e-stat.go.jp"
const ESTAT_DATA = `https://${ESTAT_HOST}/gis/statmap-search/data`
/** Survey code of the 2020 Population Census small-area (town block, oaza) boundaries (JGD2011). */
const CENSUS_2020_SMALL_AREA = "A002005212020"

/** Number of municipalities selectable in one import (the distributor builds one zip per selection; use a prefecture for many). */
const CITIES_MAX = 50

/** The 6 villages of the Northern Territories. They have codes but no Population Census small-area data. */
const NORTHERN_TERRITORIES = ["01695", "01696", "01697", "01698", "01699", "01700"]

/**
 * Select by municipality (5-digit national local government code). The list is the municipalities and wards of the region master (jp.area) as of 2020-10-01,
 * so municipalities that changed later (e.g. the 2024 ward reorganization of Hamamatsu) are not listed. If prefectures are selected, only those inside are listed.
 * Designated cities have no file under the city code, so a selected city is replaced with its wards at fetch time (expand; the list shows both the city and the wards).
 */
const CITY_SCOPE: ScenarioScopeDef = {
    id: "city",
    label: { ja_JP: "市区町村", en_US: "Municipalities" },
    list: { master: "jp.area", level: ["municipality", "ward"], parentScope: "pref", asOf: "2020-10-01", exclude: NORTHERN_TERRITORIES, expand: "ward" },
    pattern: "[0-9]{5}",
    codeKey: "jp.municipality",
    max: CITIES_MAX,
    hint: {
        ja_JP: "市区町村を選ぶと、その市区町村だけを取得します（都道府県の選択は候補を絞るだけで、取得には使いません）。候補は調査の時点（2020 年 10 月 1 日）の市区町村です。政令指定都市を選ぶと、すべての区を取得します。",
        en_US: "When municipalities are chosen, only they are fetched (the prefecture selection only narrows the choices). The choices are the municipalities as of the census date (October 1, 2020). Choosing a designated city fetches all of its wards.",
    },
}

/**
 * Files to fetch: per prefecture (47 when none is selected), or per municipality when municipalities are selected (the prefecture selection is not used).
 * Two scopes are used so that "select neither = everything" can be written (making it the union of prefectures and municipalities could import the same area twice).
 */
const estatFiles = (query: (scope: string) => string, entry: (scope: string) => string): ScenarioFileDef[] => [
    { url: `${ESTAT_DATA}?${query("pref")}`, entry: entry("pref"), each: "pref", ifEmpty: "all", onlyIfEmpty: "city" },
    { url: `${ESTAT_DATA}?${query("city")}`, entry: entry("city"), each: "city" },
]

/** Shared by e-Stat scenarios (distributor, publisher, license: the terms follow Standard Government Terms of Use 2.0, compatible with CC BY 4.0). */
const estat = (name: string) => ({
    group: "jp.estat",
    publisher: { ja_JP: "総務省統計局", en_US: "Statistics Bureau of Japan" },
    version: "2020-10-01",
    licenseClass: "open" as const,
    license: "政府統計の総合窓口（e-Stat）利用規約（政府標準利用規約 2.0 準拠。CC BY 4.0 互換） https://www.e-stat.go.jp/terms-of-use",
    attribution: `「令和2年国勢調査 ${name}」（総務省統計局）（政府統計の総合窓口(e-Stat) https://www.e-stat.go.jp/）を加工して作成`,
})
/** Fetch hosts and scopes (prefectures, municipalities). */
// A code that does not exist also returns 200 with an empty zip, so it is treated as a fetch failure (emptyZipIsError).
const ESTAT_ACQUIRE = { hosts: [ESTAT_HOST], scopes: [PREF_SCOPE, CITY_SCOPE], emptyZipIsError: true }

/** Notes for joining boundaries and statistics in SQL (written in both hints). */
const JOIN_HINT = {
    ja_JP: "SQL で境界と統計の表を結ぶときは key_code（文字列）で結びます。境界は飛び地ごとに行が分かれる（同じ key_code が複数行。kigo_e が E1・E2…）ので、数を合計するときは行が重ならないようにしてください。",
    en_US: "To join boundaries and statistical tables in SQL, join on key_code (text). Boundaries have one row per detached part (several rows share a key_code; kigo_e is E1, E2, …), so avoid double counting when summing.",
}

// ------------------------------------------------------------------ Boundaries: 2020 Population Census small-area (town block, oaza)

/**
 * Boundary attributes (29 in the source, except the serial R2KAxx and R2KAxx_ID, and DUMMY1). Only the main names are in English; the others are the distributor's attribute names in lowercase.
 * Population and households are only in the first row (E1) of a detached part; E2 and later are 0.
 */
const BOUNDARY_COLUMNS: { source: string, name: string, type: "text" | "integer" | "double precision" }[] = [
    { source: "KEY_CODE", name: "key_code", type: "text" },
    { source: "PREF", name: "prefecture_code", type: "text" },
    { source: "CITY", name: "city_code", type: "text" },
    { source: "S_AREA", name: "s_area", type: "text" },
    { source: "PREF_NAME", name: "prefecture_name", type: "text" },
    { source: "CITY_NAME", name: "municipality_name", type: "text" },
    { source: "S_NAME", name: "town_name", type: "text" },
    { source: "KIGO_E", name: "kigo_e", type: "text" },
    { source: "HCODE", name: "hcode", type: "integer" },
    { source: "AREA", name: "area", type: "double precision" },
    { source: "PERIMETER", name: "perimeter", type: "double precision" },
    { source: "KIHON1", name: "kihon1", type: "text" },
    { source: "KIHON2", name: "kihon2", type: "text" },
    { source: "KEYCODE1", name: "keycode1", type: "text" },
    { source: "KEYCODE2", name: "keycode2", type: "text" },
    { source: "AREA_MAX_F", name: "area_max_f", type: "text" },
    { source: "KIGO_D", name: "kigo_d", type: "text" },
    { source: "N_KEN", name: "n_ken", type: "text" },
    { source: "N_CITY", name: "n_city", type: "text" },
    { source: "KIGO_I", name: "kigo_i", type: "text" },
    { source: "KBSUM", name: "kbsum", type: "integer" },
    { source: "JINKO", name: "population", type: "integer" },
    { source: "SETAI", name: "households", type: "integer" },
    { source: "X_CODE", name: "x_code", type: "double precision" },
    { source: "Y_CODE", name: "y_code", type: "double precision" },
    { source: "KCODE1", name: "kcode1", type: "text" },
]

/** All of Japan (zips of 47 prefectures) is about 300 MB and 232,019 rows (measured in a full run; an estimate from Tottori's 2.5 MB and 2,503 rows gave 240 MB). */
const BOUNDARY_APPROX_BYTES = 300_000_000

const BOUNDARY: ScenarioDef = {
    id: "jp.estat.census2020_small_area",
    title: { ja_JP: "国勢調査 2020 年 小地域（町丁・字等）の境界", en_US: "2020 Census small areas (town / chome boundaries)" },
    hint: {
        ja_JP: `町丁・字等の面です。人口（population）・世帯数（households）の列を持ちます。取り込むと、KEY_CODE の列を持つ表（下の統計の表など）にジオメトリを付ける参照データになります。${JOIN_HINT.ja_JP}hcode が 8154 の行は水面調査区です。調査区から作った境界なので実際の町丁・字と一致しないことがあり、都道府県の境は接合されていません。`,
        en_US: `Polygons of towns / chome with population and households columns. Once imported, it is the reference data for adding geometry to tables that have a KEY_CODE column (such as the statistical tables below). ${JOIN_HINT.en_US} Rows with hcode 8154 are water areas. The boundaries are built from enumeration districts, may differ from the actual towns, and are not edge-matched across prefectures.`,
    },
    ...estat("小地域（町丁・字等）境界データ"),
    homepage: "https://www.e-stat.go.jp/gis/statmap-search?type=2",
    // Attributes KEY_CODE, S_AREA, KIGO_E and the geometry (grid square statistics boundaries also have KEY_CODE, but not S_AREA or KIGO_E).
    detect: { formats: ["shapefile"], columns: ["KEY_CODE", "S_AREA", "KIGO_E"], geometry: true },
    acquire: {
        ...ESTAT_ACQUIRE,
        files: estatFiles(
            scope => `dlserveyId=${CENSUS_2020_SMALL_AREA}&code={${scope}}&coordSys=1&format=shape&downloadType=5&datum=2011`,
            scope => `r2ka{${scope}}.shp`,
        ),
        approxBytes: BOUNDARY_APPROX_BYTES,
    },
    plan: {
        format: "shapefile",
        // No .cpg; LDID is 0x13.
        encoding: "shift_jis",
        columns: BOUNDARY_COLUMNS,
        // .prj is GCS_JGD_2011 (no EPSG number).
        geometry: { type: "native", column: "geom", srid: 6668 },
        defaultTable: "jp_census2020_small_areas",
        fileImportable: true,
        indexes: [["key_code"]],
    },
    provides: { reference: "jp.census2020_small_area" },
}

// ------------------------------------------------------------------ Statistics: 2020 Population Census small-area tables (CSV)

/** Common columns of statistics tables (the first 7; the second header row is empty there, so the column names stay as the item codes of the first row). */
const STAT_KEY_COLUMNS: { source: string, name: string, type: "text" | "integer" }[] = [
    { source: "KEY_CODE", name: "key_code", type: "text" },
    { source: "HYOSYO", name: "hyosyo", type: "integer" },
    { source: "CITYNAME", name: "municipality_name", type: "text" },
    { source: "NAME", name: "town_name", type: "text" },
    { source: "HTKSYORI", name: "htksyori", type: "integer" },
    { source: "HTKSAKI", name: "htksaki", type: "text" },
    { source: "GASSAN", name: "gassan", type: "text" },
]
/** Display names of the common columns (headings in the table view; item names from the e-Stat definition document). */
const STAT_KEY_LABELS: Record<string, string> = {
    key_code: "地域コード", hyosyo: "表章単位", municipality_name: "市区町村名", town_name: "町丁・字等名",
    htksyori: "秘匿処理", htksaki: "秘匿先", gassan: "合算地域",
}

/** header: display name of the heading in the table view (default: the label with half-width digits; columns inside a group use short text that does not repeat the group heading). */
type StatColumn = { label: string, name: string, type?: "double precision", header?: string }

/**
 * One statistics table. columns is the list of items (code is <table><3-digit serial>); label is the item name in the second header row (as written in the file, with full-width digits).
 * The column name built from the two header rows (core header_rows: 2) is "<code>_<item name>". bytes is the size of Tottori's zip (all of Japan is roughly 90 times that).
 */
const statTable = (p: {
    table: string, id: string, title: ScenarioDef["title"], name: string, hint?: ScenarioDef["hint"], columns: StatColumn[], bytes: number,
    /** Group headings (table view; where the same items repeat per category or breakdown columns follow). */
    columnGroups?: ScenarioDef["columnGroups"],
}): ScenarioDef => {
    const upper = p.table.toUpperCase()
    return {
        id: `jp.estat.census2020_${p.id}`,
        title: p.title,
        hint: {
            ja_JP: `${p.hint?.ja_JP ?? ""}町丁・字等ごとの表です。小地域の境界を先に取り込んであれば、key_code から面を付けて取り込みます（無ければジオメトリなしで取り込み、後から「コード → 境界」で追加できます）。hyosyo は 1＝市区町村・2＝大字や町・3＝字丁目の合計・4＝字丁目です。1 の行には市区町村の全体、3 の行には丁目をまとめた面が付くので、行どうしの面が重なります：町の単位の地図は hyosyo が 2 と 3、丁目までの地図は 2 と 4 の行で作ってください。「-」（該当数値なし。人口なら 0 人）と秘匿の「X」は空になります（秘匿の地域は htksyori が 2 で、数値は htksaki の地域に合算されています）。${JOIN_HINT.ja_JP}`,
            en_US: `${p.hint?.en_US ?? ""}A table per town / chome. If the small-area boundaries are already imported, polygons are attached from key_code at import time (otherwise it is imported without geometry and can get it later by "code → boundary"). hyosyo is 1 = municipality, 2 = town, 3 = total of chome, 4 = chome. Rows with 1 get the whole municipality and rows with 3 get the union of their chome, so polygons overlap across rows: use rows with hyosyo 2 and 3 for a town-level map, and 2 and 4 for a chome-level map. "-" (not applicable; zero for counts) and suppressed "X" become null (suppressed areas have htksyori 2 and are summed into the area in htksaki). ${JOIN_HINT.en_US}`,
        },
        ...estat(`小地域集計 ${p.name}`),
        homepage: "https://www.e-stat.go.jp/gis/statmap-search?type=1",
        acquire: {
            ...ESTAT_ACQUIRE,
            files: estatFiles(scope => `statsId=${upper}&code={${scope}}&downloadType=2`, scope => `tbl${upper}C{${scope}}.txt`),
            approxBytes: p.bytes * 90,
        },
        plan: {
            format: "csv",
            encoding: "shift_jis",
            header_rows: 2,
            columns: [
                ...STAT_KEY_COLUMNS,
                ...p.columns.map((c, i) => ({
                    source: `${upper}${String(i + 1).padStart(3, "0")}_${c.label}`, name: c.name, type: c.type ?? "integer" as const, normalize: ["jp.estat_value"],
                })),
            ],
            geometry: { type: "none" },
            // If the small-area boundaries (reference data) are imported, polygons are attached from KEY_CODE.
            geometryWithReference: { type: "code_join", source: "KEY_CODE", code: "jp.census2020_small_area", column: "geom" },
            defaultTable: `jp_census2020_${p.id}`,
            fileImportable: true,
            indexes: [["key_code"]],
        },
        columnLabels: Object.fromEntries([
            ...Object.entries(STAT_KEY_LABELS),
            ...p.columns.map(c => [c.name, c.header ?? halfWidth(c.label)]),
        ].map(([name, label]) => [name, { ja_JP: label }])),
        ...(p.columnGroups ? { columnGroups: p.columnGroups } : {}),
    }
}

/** Half-width digits -> full-width (item names in statistics tables are written that way). */
const fullWidth = (s: string) => s.replace(/[0-9]/g, d => String.fromCharCode(0xff10 + Number(d)))
/** Full-width digits -> half-width (display names of headings). */
const halfWidth = (s: string) => s.replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xff10 + 0x30))

/** Age in 5-year classes (ages 0-4 ... 70-74) and 4 groupings. prefix is the head of the item name (total, male, female); name is the head of the column name. */
const ageColumns = (prefix: string, total: StatColumn, name: string): StatColumn[] => [
    // Total including unknown age (mentioned in the hint; kept short to fit the width of a numeric column).
    { ...total, header: "総数" },
    ...Array.from({ length: 15 }, (_v, i) => ({ label: fullWidth(`${prefix}${i * 5}～${i * 5 + 4}歳`), name: `${name}_${i * 5}_${i * 5 + 4}`, header: `${i * 5}〜${i * 5 + 4} 歳` })),
    { label: fullWidth(`${prefix}15歳未満`), name: `${name}_under_15`, header: "15 歳未満" },
    { label: fullWidth(`${prefix}15～64歳`), name: `${name}_15_64`, header: "15〜64 歳" },
    { label: fullWidth(`${prefix}65歳以上`), name: `${name}_65_over`, header: "65 歳以上" },
    { label: fullWidth(`${prefix}75歳以上`), name: `${name}_75_over`, header: "75 歳以上" },
]

/** Columns of the three categories of the age table (total, male, female). Also used for group headings. */
const AGE_TOTAL = ageColumns("総数", { label: "総数、年齢「不詳」含む", name: "population" }, "age")
const AGE_MALE = ageColumns("男", { label: "男の総数、年齢「不詳」含む", name: "male" }, "male")
const AGE_FEMALE = ageColumns("女", { label: "女の総数、年齢「不詳」含む", name: "female" }, "female")
const names = (columns: StatColumn[]) => columns.map(c => c.name)

export const JP_ESTAT_SCENARIOS: ScenarioDef[] = [
    BOUNDARY,
    statTable({
        table: "T001081", id: "population", name: "男女別人口総数及び世帯総数", bytes: 42_396,
        title: { ja_JP: "国勢調査 2020 年 小地域 男女別人口・世帯数", en_US: "2020 Census small areas: population by sex and households" },
        columns: [
            { label: "人口総数", name: "population" }, { label: "男", name: "male" }, { label: "女", name: "female" }, { label: "世帯総数", name: "households" },
        ],
    }),
    statTable({
        table: "T001082", id: "age", name: "年齢（5歳階級、4区分）別、男女別人口", bytes: 171_165,
        title: { ja_JP: "国勢調査 2020 年 小地域 年齢（5 歳階級）別・男女別人口", en_US: "2020 Census small areas: population by age (5-year groups) and sex" },
        hint: {
            ja_JP: "総数（age_…）・男（male_…）・女（female_…）ごとに、5 歳階級（0〜4 歳 … 70〜74 歳）と 15 歳未満・15〜64 歳・65 歳以上・75 歳以上の人口です。総数（population・male・female）は年齢不詳を含みます。",
            en_US: "Population by 5-year age group (0–4 … 70–74) and under 15 / 15–64 / 65 and over / 75 and over, for total (age_…), male (male_…) and female (female_…). The totals (population, male, female) include age unknown. ",
        },
        columns: [
            ...AGE_TOTAL, ...AGE_MALE, ...AGE_FEMALE,
        ],
        columnGroups: [
            { label: { ja_JP: "総数", en_US: "Total" }, columns: names(AGE_TOTAL) },
            { label: { ja_JP: "男", en_US: "Male" }, columns: names(AGE_MALE) },
            { label: { ja_JP: "女", en_US: "Female" }, columns: names(AGE_FEMALE) },
        ],
    }),
    statTable({
        table: "T001083", id: "household_size", name: "世帯人員別一般世帯数", bytes: 58_637,
        title: { ja_JP: "国勢調査 2020 年 小地域 世帯人員別の一般世帯数", en_US: "2020 Census small areas: private households by size" },
        columns: [
            { label: fullWidth("一般世帯数（世帯人員6人以上含む）"), name: "general_households" },
            ...[1, 2, 3, 4, 5].map(n => ({ label: fullWidth(`世帯人員${n}人`), name: `households_${n}`, header: `${n} 人` })),
            { label: "一般世帯人員", name: "general_household_members" },
            { label: fullWidth("1世帯当たり人員"), name: "persons_per_household", type: "double precision" as const },
        ],
        columnGroups: [{ label: { ja_JP: "世帯人員別の一般世帯数（世帯人員）", en_US: "Private households by size (members)" }, columns: [1, 2, 3, 4, 5].map(n => `households_${n}`) }],
    }),
    statTable({
        table: "T001084", id: "family_type", name: "世帯の家族類型別一般世帯数", bytes: 54_423,
        title: { ja_JP: "国勢調査 2020 年 小地域 家族類型別の一般世帯数", en_US: "2020 Census small areas: private households by family type" },
        columns: [
            { label: "一般世帯総数", name: "general_households" },
            { label: "親族のみの世帯", name: "relatives_only" },
            { label: "核家族世帯", name: "nuclear", header: "総数" },
            { label: "うち夫婦のみの世帯", name: "couple_only", header: "夫婦のみ" },
            { label: "うち夫婦と子供から成る世帯", name: "couple_with_children", header: "夫婦と子供" },
            { label: "核家族以外の世帯", name: "non_nuclear" },
            { label: fullWidth("6歳未満世帯員のいる一般世帯総数"), name: "with_under_6", header: "6 歳未満のいる世帯" },
            { label: fullWidth("18歳未満世帯員のいる一般世帯総数"), name: "with_under_18", header: "18 歳未満のいる世帯" },
            { label: fullWidth("65歳以上世帯員のいる一般世帯総数"), name: "with_65_over", header: "65 歳以上のいる世帯" },
        ],
        columnGroups: [
            { label: { ja_JP: "核家族世帯", en_US: "Nuclear families" }, columns: ["nuclear", "couple_only", "couple_with_children"] },
            { label: { ja_JP: "世帯員の年齢別", en_US: "By age of members" }, columns: ["with_under_6", "with_under_18", "with_65_over"] },
        ],
    }),
    statTable({
        table: "T001085", id: "tenure", name: "住宅の所有の関係別一般世帯数", bytes: 34_795,
        title: { ja_JP: "国勢調査 2020 年 小地域 住宅の所有の関係別の一般世帯数", en_US: "2020 Census small areas: private households by tenure" },
        columns: [
            { label: "住宅に住む一般世帯", name: "households_in_housing" }, { label: "持ち家", name: "owned" }, { label: "民営借家", name: "private_rented" },
        ],
    }),
    statTable({
        table: "T001086", id: "building_type", name: "住宅の建て方別世帯数", bytes: 39_011,
        title: { ja_JP: "国勢調査 2020 年 小地域 住宅の建て方別の世帯数", en_US: "2020 Census small areas: households by type of building" },
        columns: [
            { label: "主世帯数", name: "main_households" },
            { label: "一戸建", name: "detached" },
            { label: "長屋建", name: "row_house" },
            { label: "共同住宅", name: "apartment", header: "総数" },
            { label: fullWidth("共同住宅1・2階建"), name: "apartment_1_2f", header: "1・2 階建" },
            { label: fullWidth("共同住宅3～5階建"), name: "apartment_3_5f", header: "3〜5 階建" },
            { label: fullWidth("共同住宅6～10階建"), name: "apartment_6_10f", header: "6〜10 階建" },
            { label: fullWidth("共同住宅11階建以上"), name: "apartment_11f_over", header: "11 階建以上" },
            { label: "その他", name: "other" },
        ],
        columnGroups: [
            { label: { ja_JP: "共同住宅", en_US: "Apartments" }, columns: ["apartment", "apartment_1_2f", "apartment_3_5f", "apartment_6_10f", "apartment_11f_over"] },
        ],
    }),
]
