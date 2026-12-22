// Scenarios for Japanese open data. They build, from published data, the reference data used by code_join (municipality code / postal code -> boundary),
// SRID scoring (whether a point falls in the polygon of the address's municipality) and geocoding (address -> coordinate).
//
// Design:
// - Reference data is an **imported table** (in the user's schema, with the same privileges as an ordinary import). The table to use is fixed to one by import.reference in app.yaml.
// - **Only the latest edition is kept.** A new edition replaces the table with TRUNCATE + COPY (the OID does not change, so dependent VIEWs, layers and the uid in tables_info stay valid).
// - N03 is dissolved to one row per code on import (features per island or detached part become one MultiPolygon). Designated cities are held per ward,
//   and the city code (e.g. 01100) merges the wards at join time.
// - Published data is fetched automatically by kazamap (only from the fixed URLs below; users never enter a URL). For closed networks, a route that hands a file to the same Plan
//   is kept (source set to upload).
// - Postal codes are tied to municipality codes with KEN_ALL and turned into municipality polygons (precision down to the municipality).
// - The reference data for geocoding is the town blocks, residential city blocks and residences of the Address Base Registry (ABR).
//   Lot numbers are not used by default and remain as an optional route (jp.abr.parcel; select municipalities and fetch; about 3 GB nationwide).
//   ABR keeps the body and the position reference (_pos) in separate files, so they are joined by key at import.
//
// Definitions are data-only manifests (no functions). They only build the Plan's initial values (execution is the ordinary import pipeline;
// template expansion, scope checks and file detection are in the core shared/ingest/scenarios.ts). The column presets for National Land Numerical Information
// (column definitions in ksj.ts) are also held as part of the manifest (columnPreset). Must not depend on Node APIs.
//
// SECURITY (SSRF): only hosts listed in acquire.hosts enter the safe_fetch allowlist. A URL is built only from the templates below and from checked scope values
// (prefectures from a fixed list; municipalities as 6 digits with check digit = pattern and codeKey); the host is fixed in the template. When changing: keep it that way.

import type { ScenarioDef, ScenarioFileDef, ScenarioGroupDef, ScenarioScopeDef } from "kazamap-plugin-api"
import { KSJ_COLUMNS } from "./ksj"
import { A31A_ZIPS, A31B_ZIPS, L03B_IN_DIR, L03B_ZIPS, N13_ZIPS } from "./ksj_lists"
import { PREFECTURES } from "./prefectures"

export const JP_SCENARIO_GROUPS: ScenarioGroupDef[] = [
    { id: "jp.ksj", label: { ja_JP: "国土数値情報（国土交通省）", en_US: "National Land Numerical Information (MLIT)" } },
    { id: "jp.japanpost", label: { ja_JP: "日本郵便", en_US: "Japan Post" } },
    { id: "jp.abr", label: { ja_JP: "アドレス・ベース・レジストリ（デジタル庁）", en_US: "Address Base Registry (Digital Agency)" }, extension: true },
]

/** Prefecture codes (01 to 47; JIS X 0401). */
const PREFECTURE_CODES = PREFECTURES.map((_p, i) => String(i + 1).padStart(2, "0"))

/** Select by prefecture (nationwide when none is selected). */
export const PREF_SCOPE: ScenarioScopeDef = {
    id: "pref",
    label: { ja_JP: "都道府県", en_US: "Prefectures" },
    values: PREFECTURES.map((name, i) => ({ value: PREFECTURE_CODES[i], label: { ja_JP: name } })),
    // Moves the small map in the scope field to the selected prefecture.
    bbox: { master: "jp.area", level: "pref" },
}

/** Number of municipalities selectable in one import (ABR lot numbers; one municipality is tens of MB). */
const CITIES_MAX = 50

/**
 * Select by municipality (ABR lot numbers; there are no nationwide or per-prefecture files). The value is the 6-digit national local government code with check digit (ABR lg_code)
 * and goes into the fetch URL (the check digit is verified with the code key jp.municipality). The list is the existing municipalities and wards of designated cities of the region master (jp.area)
 * (designated cities themselves are listed too, as in the municipality rows of the town block reference data).
 */
const CITY_SCOPE: ScenarioScopeDef = {
    id: "city",
    label: { ja_JP: "市区町村", en_US: "Municipalities" },
    list: { master: "jp.area", level: ["municipality", "ward"], value: "extra.lg_code" },
    pattern: "[0-9]{6}",
    codeKey: "jp.municipality",
    required: true,
    max: CITIES_MAX,
    hint: {
        ja_JP: "地番は市区町村ごとに取得します（1 つで数 MB〜数十 MB）。住居表示の無い地区の番地まで引けるようになります。",
        en_US: "Parcels are fetched per municipality (a few MB to tens of MB each). Lot numbers outside residence-indication areas become searchable.",
    },
}

// ------------------------------------------------------------------ National Land Numerical Information: Administrative Area (N03)

const N03_VERSION = "2026-01-01"
const N03_STEM = `N03-${N03_VERSION.replaceAll("-", "")}`
const N03_BASE = `https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-${N03_VERSION.slice(0, 4)}`

/** N03 attribute -> column name (same as the column preset; English snake_case). */
const N03_COLUMNS = KSJ_COLUMNS.n03.columns.map(c => ({ source: c.source, name: c.name }))

/**
 * Licenses of National Land Numerical Information (the "terms of use of this data" on the description page; checked against the latest edition of each dataset).
 * The commercial-use one follows the old Kokudo Joho terms (its redistribution conditions differ from CC BY).
 */
const KSJ_LICENSES = {
    open: "オープンデータ（CC BY 4.0）",
    commercial_ok: "商用可（国土数値情報利用約款 https://nlftp.mlit.go.jp/ksj/other/agreement_02.html ）",
    // Partly restricted: the whole is CC BY 4.0, and conditions per scope value (prefecture) are written in the scope's license.
    partial: "オープンデータ（CC BY 4.0（一部制限））。都道府県ごとの利用条件を確認すること",
    noncommercial: "非商用（国土数値情報利用約款 https://nlftp.mlit.go.jp/ksj/other/agreement_02.html 。複製物の再配布もできない）",
} as const

/** Shared by National Land Numerical Information (distributor, publisher, license, attribution; the attribution holds the description page URL as in the example of the terms of use). */
const ksj = (code: string, name: string, version: string, year: string, licenseClass: keyof typeof KSJ_LICENSES = "open", page = `${code}-${year}`) => {
    // Description pages are mostly KsjTmplt-<ID>-<year>.html, but some have no year (W05) or a name different from the ID (mesh1000r6).
    const homepage = `https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-${page}.html`
    return {
        group: "jp.ksj",
        publisher: { ja_JP: "国土交通省", en_US: "MLIT" },
        version,
        licenseClass,
        license: KSJ_LICENSES[licenseClass],
        attribution: `「国土数値情報（${name}データ）」（国土交通省）（${homepage}）を加工して作成`,
        homepage,
    }
}

const KSJ_HOST = "nlftp.mlit.go.jp"
const KSJ_DATA = `https://${KSJ_HOST}/ksj/gml/data`

/** Hint for scenarios that do not write columns (imported with the original columns). */
const KSJ_RAW_COLUMNS_HINT = {
    ja_JP: "列は配布元の属性名を小文字にした名前（P11_001 → p11_001）で取り込みます。列の意味は配布元のページの「属性情報」を見てください。",
    en_US: "Columns are imported with the publisher's attribute names in lower case (P11_001 → p11_001). See \"attribute information\" on the publisher's page for their meaning.",
}

type KsjColumnType = "text" | "integer" | "double precision" | "date"
/** Builds the Plan's columns from a column preset (type only where specified; the rest are text). If sources is given, only those columns (another layer of the same zip). */
const ksjColumns = (part: { columns: { source: string, name: string }[] }, types: Record<string, KsjColumnType> = {}, sources?: string[]) =>
    part.columns
        .filter(c => !sources || sources.includes(c.source))
        .map(c => ({ source: c.source, name: c.name, type: types[c.source] ?? "text" as KsjColumnType }))

/**
 * Manifest for automatic fetching of National Land Numerical Information. The names inside the zips, encodings and .prj were checked by reading only the end-of-zip listing and the head of the DBF
 * (for the per-prefecture ones, all 47). Coordinates are all JGD2011 lat/lon.
 * scope is the fetch scope (true means prefectures; regional development bureaus and primary grid squares are handled separately).
 */
const ksjAcquired = (p: {
    id: string, code: string, name: string, title: ScenarioDef["title"], hint?: ScenarioDef["hint"], notices?: ScenarioDef["notices"],
    version: string, year: string, page?: string, licenseClass?: keyof typeof KSJ_LICENSES, columnPreset?: ScenarioDef["columnPreset"],
    files: ScenarioFileDef[], scope?: true | ScenarioScopeDef, approxBytes: number, srid?: number,
    encoding: "utf-8" | "shift_jis", columns?: { source: string, name: string, type: KsjColumnType }[], defaultTable: string,
    columnGroups?: ScenarioDef["columnGroups"], columnLabels?: ScenarioDef["columnLabels"],
}): ScenarioDef => ({
    id: p.id,
    title: p.title,
    // Columns that are not written keep the distributor's attribute names, so say so.
    ...(p.hint || !p.columns ? { hint: p.hint ?? KSJ_RAW_COLUMNS_HINT } : {}),
    ...(p.notices ? { notices: p.notices } : {}),
    ...ksj(p.code, p.name, p.version, p.year, p.licenseClass, p.page),
    ...(p.columnPreset ? { columnPreset: p.columnPreset } : {}),
    acquire: { hosts: [KSJ_HOST], ...(p.scope ? { scopes: [p.scope === true ? PREF_SCOPE : p.scope] } : {}), files: p.files, approxBytes: p.approxBytes },
    plan: {
        format: "shapefile",
        // Some data (P04) have no .cpg or an LDID of 0, so the checked encoding is written.
        encoding: p.encoding,
        // Omitted means the original columns (for datasets with many columns). Names are lowercased (so SQL needs no quotes).
        ...(p.columns ? { columns: p.columns } : { column_case: "lower" as const }),
        // JGD2011 (6668) is the default. Old data is JGD2000 (4612), and some have no .prj (W09).
        geometry: { type: "native", column: "geom", srid: p.srid ?? 6668 },
        defaultTable: p.defaultTable,
        fileImportable: true,
    },
    ...(p.columnLabels ? { columnLabels: p.columnLabels } : {}),
    ...(p.columnGroups ? { columnGroups: p.columnGroups } : {}),
})

/** Turns column display names (Japanese only; the attribute names of National Land Numerical Information) into the contract form. */
const jaLabels = (labels: Record<string, string>): NonNullable<ScenarioDef["columnLabels"]> =>
    Object.fromEntries(Object.entries(labels).map(([name, label]) => [name, { ja_JP: label }]))

/**
 * Group headings for station passenger counts (S12): per fiscal year, 4 columns (duplicate code, data presence code, remarks, passenger count) run from S12_006
 * (fiscal 2011 is S12_006 to 009 ... fiscal 2024 is S12_058 to 061; see the description page KsjTmplt-S12-2024.html). Column names are the lowercased names after import.
 */
const S12_FIRST_YEAR = 2011
const S12_LAST_YEAR = 2024
const S12_YEARS = Array.from({ length: S12_LAST_YEAR - S12_FIRST_YEAR + 1 }, (_v, i) => i)
const s12YearColumn = (i: number, k: number) => `s12_${String(6 + i * 4 + k).padStart(3, "0")}`
const S12_YEAR_ITEMS = ["重複コード", "データ有無コード", "備考", "乗降客数"]
const S12_COLUMN_GROUPS: ScenarioDef["columnGroups"] = S12_YEARS.map(i => ({
    label: { ja_JP: `${S12_FIRST_YEAR + i} 年度`, en_US: `FY${S12_FIRST_YEAR + i}` },
    columns: S12_YEAR_ITEMS.map((_item, k) => s12YearColumn(i, k)),
}))
const S12_COLUMN_LABELS = jaLabels({
    s12_001: "駅名", s12_001c: "駅コード", s12_001g: "グループコード", s12_002: "運営会社", s12_003: "路線名", s12_004: "鉄道区分", s12_005: "事業者種別",
    ...Object.fromEntries(S12_YEARS.flatMap(i => S12_YEAR_ITEMS.map((item, k) => [s12YearColumn(i, k), item]))),
})

/**
 * Group headings for the future population grid square estimate: every 5 years from 2025 to 2070, the suppression symbol, the merge target, the total, the 5-year age classes (PT01 to PT20),
 * the categories (PTA to PTE) and the ratios (RTA to RTE) repeat (the "<item>_20XX" of the description page KsjTmplt-mesh1000r6.html). DBF attribute names are at most 10 characters,
 * and HITOKU and GASSAN should appear without "_", so both forms are written (names that do not exist are not used).
 * The real column order (whether grouped by year) was not checked; if it is not grouped, only adjacent columns get fine-grained headings.
 */
const MESH_PROJECTION_BANDS = ["0〜14 歳", "15〜64 歳", "65 歳以上", "75 歳以上", "80 歳以上"]
/** Item (attribute name with a lowercased head) -> display name (both sexes). */
const MESH_PROJECTION_ITEMS: Record<string, string> = {
    hitoku: "秘匿記号", gassan: "合算先メッシュ", ptn: "総数（秘匿なし）", pt00: "総数",
    ...Object.fromEntries(Array.from({ length: 19 }, (_v, i) => [`pt${String(i + 1).padStart(2, "0")}`, `${i * 5}〜${i * 5 + 4} 歳`])),
    pt20: "95 歳以上",
    ...Object.fromEntries(MESH_PROJECTION_BANDS.map((band, k) => [`pt${"abcde"[k]}`, band])),
    ...Object.fromEntries(MESH_PROJECTION_BANDS.map((band, k) => [`rt${"abcde"[k]}`, `${band}の比率`])),
}
const MESH_PROJECTION_YEARS = Array.from({ length: 10 }, (_v, i) => 2025 + i * 5)
const meshYearColumns = (item: string, year: number) => [`${item}_${year}`, `${item}${year}`]
const MESH_PROJECTION_COLUMN_GROUPS: ScenarioDef["columnGroups"] = MESH_PROJECTION_YEARS.map(year => ({
    label: { ja_JP: `${year} 年`, en_US: String(year) },
    columns: Object.keys(MESH_PROJECTION_ITEMS).flatMap(item => meshYearColumns(item, year)),
}))
const MESH_PROJECTION_COLUMN_LABELS = jaLabels({
    mesh_id: "基準地域メッシュコード", shicode: "行政区域コード", ptn_2020: "2020 年の総数人口",
    ...Object.fromEntries(MESH_PROJECTION_YEARS.flatMap(year =>
        Object.entries(MESH_PROJECTION_ITEMS).flatMap(([item, label]) => meshYearColumns(item, year).map(name => [name, label])))),
})

/**
 * Prefectures of Sediment Disaster Warning Areas (A33): six prefectures are published with conditions (2025 description page; the conditions are in the distributor's xlsx, whose contents were not checked).
 * The other 41 prefectures allow commercial use and redistribution (the whole data is CC BY 4.0).
 */
const A33_CONDITIONAL = ["14", "26", "30", "31", "34", "42"]
const A33_CONDITIONS_URL = "https://nlftp.mlit.go.jp/ksj/gml/codelist/A33_permision_R7.xlsx"
const A33_PREF_SCOPE: ScenarioScopeDef = {
    ...PREF_SCOPE,
    values: PREF_SCOPE.values!.map(v => A33_CONDITIONAL.includes(v.value) ? {
        ...v,
        license: {
            licenseClass: "partial" as const,
            license: "条件付公開（公開の条件は配布元の「データの公開条件」の xlsx を確認すること）",
            attribution: "「国土数値情報（土砂災害警戒区域データ）」（国土交通省）（https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-A33-2025.html）を加工して作成",
            url: A33_CONDITIONS_URL,
        },
    } : v),
}

/** Edition year per prefecture of rivers (W05; the W05-<year> in the URL), and the inner folder (only 01 and 32 are under <name>-g_GML/). Checked with HEAD for all 47 and the zip listings. */
const W05_YEARS: Record<string, string[]> = {
    "09": ["01", "25", "26", "27", "28", "29", "30"],
    "08": ["08", "09", "10", "11", "12", "13", "14", "19", "20", "21", "22", "23", "24", "31", "32", "33", "34", "35"],
    "07": ["02", "03", "04", "05", "06", "07", "15", "16", "17", "18", "40", "41", "42", "43", "44", "45", "46", "47"],
    "06": ["36", "37", "38", "39"],
}
const W05_IN_DIR = ["01", "32"]
const W05_FILES: ScenarioFileDef[] = Object.entries(W05_YEARS).flatMap(([yy, prefs]) => {
    const base = `${KSJ_DATA}/W05/W05-${yy}/W05-${yy}_{pref}_GML.zip`
    const stem = `W05-${yy}_{pref}-g`
    const inDir = prefs.filter(p => W05_IN_DIR.includes(p))
    const atRoot = prefs.filter(p => !W05_IN_DIR.includes(p))
    return [
        ...(atRoot.length ? [{ url: base, entry: `${stem}_Stream.shp`, each: "pref", ifEmpty: "all" as const, only: atRoot }] : []),
        ...(inDir.length ? [{ url: base, entry: `${stem}_GML/${stem}_Stream.shp`, each: "pref", ifEmpty: "all" as const, only: inDir }] : []),
    ]
})

/** Prefectures of the 2018 edition of urban areas (A09): Aichi (23) is not distributed (404; checked with HEAD for all 47). */
const A09_PREF_SCOPE: ScenarioScopeDef = { ...PREF_SCOPE, values: PREF_SCOPE.values!.filter(v => v.value !== "23") }

// ------------------------------------------------------------------ National Land Numerical Information: regional development bureau and primary grid square scopes
// The zip list (size and contents) is in ksj_lists.ts. Scope values are a fixed list of only those distributed (the value goes into the fetch URL).

/** The distributor's MB (1 MB = 1,048,576 bytes) -> bytes. */
const mib = (mb: number) => Math.round(mb * 1024 * 1024)
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** Display name of a primary grid square (4 digits): number and extent (the first 2 digits are latitude x 1.5; the last 2 digits are longitude minus 100). */
const mesh1Label = (code: string): ScenarioScopeDef["label"] => {
    const south = Number(code.slice(0, 2)) / 1.5
    const west = Number(code.slice(2)) + 100
    const [from, to] = [south.toFixed(2), (south + 2 / 3).toFixed(2)]
    return { ja_JP: `${code}（北緯 ${from}〜${to}°・東経 ${west}〜${west + 1}°）`, en_US: `${code} (${from}–${to}°N, ${west}–${west + 1}°E)` }
}

/**
 * Select by primary grid square (about 80 km square; A31b, L03-b, N13). bytes maps a grid square to the size of the zip fetched for it (only distributed grid squares).
 * Selecting none means all of Japan (several GB and tens of millions of features; the size is shown on screen; selecting everything is allowed).
 */
const mesh1Scope = (bytes: Record<string, number>): ScenarioScopeDef => ({
    id: "mesh",
    label: { ja_JP: "1 次メッシュ", en_US: "Primary mesh cells" },
    values: Object.keys(bytes).sort().map(code => ({ value: code, label: mesh1Label(code), approxBytes: bytes[code] })),
    hint: {
        ja_JP: "1 次メッシュ（約 80 km 四方）の番号で選びます。上 2 桁は緯度の 1.5 倍、下 2 桁は経度から 100 を引いた数です（東京駅は 5339、大阪駅は 5235）。",
        en_US: "Choose by primary mesh code (about 80 km square): the first two digits are latitude × 1.5 and the last two are longitude − 100 (Tokyo Station is 5339, Osaka Station is 5235).",
    },
})

/** Regional development bureaus (scope numbers 81 to 89 of National Land Numerical Information; the unit of rivers managed by the state). */
const REGIONAL_BUREAUS = ["北海道開発局", "東北地方整備局", "関東地方整備局", "北陸地方整備局", "中部地方整備局", "近畿地方整備局", "中国地方整備局", "四国地方整備局", "九州地方整備局"]

/**
 * Categories of flood inundation assumed areas (numbers as in ksj_lists.ts = numbers in attribute names). entry is the leading number of the file name inside the zip: house collapse flood areas
 * put flood flow (41) and riverbank erosion (42) into one table (the columns are the same; they are told apart by the hazard area category column).
 */
const A31_CATEGORIES = {
    "1": { id: "planned", entry: "10", table: "flood_planned", title: { ja_JP: "洪水浸水想定区域 計画規模", en_US: "Flood inundation, planned scale" } },
    "2": { id: "max", entry: "20", table: "flood_max", title: { ja_JP: "洪水浸水想定区域 想定最大規模", en_US: "Flood inundation, maximum assumed" } },
    "3": { id: "duration", entry: "30", table: "flood_duration", title: { ja_JP: "浸水継続時間", en_US: "Flood inundation duration" } },
    "4": { id: "house_collapse", entry: "4*", table: "flood_house_collapse", title: { ja_JP: "家屋倒壊等氾濫想定区域", en_US: "Flood house-collapse hazard zones" } },
} as const
const A31_CATEGORY_IDS = ["1", "2", "3", "4"] as const
/** River type (zip name): 10 = flood forecast and water-level notice rivers, 20 = other rivers. Both go into the same table. */
const A31_RIVER_KINDS = ["10", "20"]

const A31_NOTICES = [{
    ja_JP: "洪水浸水想定は、支川の氾濫・前提の降雨を超える降雨・高潮・内水による氾濫などを考慮していません。区域の外でも浸水することや、実際の浸水深がこれより大きくなることがあります（配布元の注意事項）。",
    en_US: "The flood inundation assumptions do not consider tributary flooding, rainfall beyond the assumed amount, storm surges or inland flooding. Areas outside may also flood, and actual depths may exceed these (publisher's notes).",
}]
const A31_HINT_COMMON = {
    ja_JP: "配布元のページの「このデータの使用許諾条件」と注意事項も確認してください（都道府県ごとの利用条件があればそれに従います）。階級は国土数値情報の製品仕様の値で、公表図と色分けが違うことがあります。",
    en_US: "Also check the license conditions and notes on the publisher's page (prefecture-specific conditions apply where they exist). Ranks follow the product specification and may differ from the published maps.",
}

/** Zips of A31a (per river) that contain the category ("administrator_river type"). */
const a31aZipsOf = (cat: string) => Object.keys(A31A_ZIPS).filter(k => A31A_ZIPS[k][1].includes(cat))

/** Scope of A31a administrators (regional development bureaus and prefectures): only values that have a zip with the category. The size is the sum of the zips of river types 10 and 20. */
const a31aScope = (cat: string): ScenarioScopeDef => {
    const zips = a31aZipsOf(cat)
    const bytesOf = (area: string) => mib(sum(zips.filter(k => k.startsWith(`${area}_`)).map(k => A31A_ZIPS[k][0])))
    const areas = [
        ...REGIONAL_BUREAUS.map((name, i) => ({ value: String(81 + i), label: { ja_JP: `${name}（国管理河川）` } })),
        ...PREF_SCOPE.values!.map(v => ({ value: v.value, label: { ja_JP: `${v.label.ja_JP}（都道府県管理河川）` } })),
    ]
    return {
        id: "area",
        label: { ja_JP: "河川管理者", en_US: "River administrators" },
        values: areas.filter(a => zips.some(k => k.startsWith(`${a.value}_`))).map(a => ({ ...a, approxBytes: bytesOf(a.value) })),
        hint: {
            ja_JP: "国管理河川は地方整備局（北海道は北海道開発局）、都道府県管理河川は都道府県で選びます。ある場所の区域をそろえるには、その場所の地方整備局と都道府県の両方を選んでください。",
            en_US: "Rivers managed by the national government are chosen by regional bureau, and those managed by prefectures by prefecture. To cover a place, choose both its regional bureau and its prefecture.",
        },
    }
}
/** Files of A31a: per river type, only the administrators' zips that contain the category (only). Inside a zip, `<category folder>/A31a-<number>-25_<administrator>_<river number>_<type>.shp` exists per river. */
const a31aFiles = (cat: string, entry: string): ScenarioFileDef[] => A31_RIVER_KINDS.flatMap(kind => {
    const only = a31aZipsOf(cat).filter(k => k.endsWith(`_${kind}`)).map(k => k.slice(0, 2))
    return only.length ? [{ url: `${KSJ_DATA}/A31a/A31a-25/A31a-25_{area}_${kind}_SHP.zip`, entry: `*/A31a-${entry}-25_{area}_*.shp`, each: "area", ifEmpty: "all" as const, only }] : []
})

/** Zips of A31b (primary grid square) that contain the category ("river type_grid square"). */
const a31bZipsOf = (cat: string) => Object.keys(A31B_ZIPS).filter(k => A31B_ZIPS[k][1].includes(cat))
/** Scope of A31b: grid squares that have a zip with the category. The size is the sum of the zips of river types 10 and 20. */
const a31bScope = (cat: string): ScenarioScopeDef => {
    const bytes: Record<string, number> = {}
    for (const k of a31bZipsOf(cat)) { bytes[k.slice(3)] = (bytes[k.slice(3)] ?? 0) + mib(A31B_ZIPS[k][0]) }
    return mesh1Scope(bytes)
}
/** Files of A31b: one per river type (inside a zip, `<category folder>/A31b-<number>-25_<type>_<grid square>.shp`). */
const a31bFiles = (cat: string, entry: string): ScenarioFileDef[] => A31_RIVER_KINDS.map(kind => ({
    url: `${KSJ_DATA}/A31b/A31b-25/A31b-25_${kind}_{mesh}_SHP.zip`,
    entry: `*/A31b-${entry}-25_${kind}_{mesh}.shp`,
    each: "mesh",
    ifEmpty: "all" as const,
    only: a31bZipsOf(cat).filter(k => k.startsWith(`${kind}_`)).map(k => k.slice(3)),
}))

/** Two scenarios for one category of flood inundation assumed areas (A31a per river, A31b primary grid square; 2025 edition). */
const a31Scenarios = (cat: (typeof A31_CATEGORY_IDS)[number]): ScenarioDef[] => {
    const c = A31_CATEGORIES[cat]
    const a = KSJ_COLUMNS[`a31a_${cat}`]
    const b = KSJ_COLUMNS[`a31b_${cat}`]
    return [
        ksjAcquired({
            id: `jp.ksj.a31a_${c.id}`,
            code: "A31a", name: "洪水浸水想定区域", version: "2025", year: "2025",
            title: { ja_JP: `${c.title.ja_JP}（A31a・河川単位）`, en_US: `${c.title.en_US}, by river (A31a)` },
            hint: {
                ja_JP: `河川ごとの区域です（同じ場所に複数の河川の区域が重なります）。${A31_HINT_COMMON.ja_JP}`,
                en_US: `Areas per river (areas of several rivers overlap). ${A31_HINT_COMMON.en_US}`,
            },
            notices: A31_NOTICES,
            columnPreset: a,
            scope: a31aScope(cat),
            files: a31aFiles(cat, c.entry),
            approxBytes: mib(sum(a31aZipsOf(cat).map(k => A31A_ZIPS[k][0]))),
            // No .cpg and LDID is 0x13 (checked on the head of the DBFs of the five categories for Tokyo).
            encoding: "shift_jis",
            columns: ksjColumns(a, { [`A31a_${cat}05`]: "integer" }),
            defaultTable: `jp_${c.table}_by_river`,
        }),
        ksjAcquired({
            id: `jp.ksj.a31b_${c.id}`,
            code: "A31b", name: "洪水浸水想定区域", version: "2025", year: "2025",
            title: { ja_JP: `${c.title.ja_JP}（A31b・1 次メッシュ）`, en_US: `${c.title.en_US}, by mesh (A31b)` },
            hint: {
                ja_JP: `1 次メッシュごとに河川をまとめた面で、属性はランク（区分）だけです。洪水予報河川・水位周知河川とその他の河川のファイルを 1 つのテーブルに入れます。${A31_HINT_COMMON.ja_JP}`,
                en_US: `Areas merged across rivers per mesh, with only the rank (class). Files for forecast / water-level rivers and other rivers go into one table. ${A31_HINT_COMMON.en_US}`,
            },
            notices: A31_NOTICES,
            // With one column it is not a column preset (shown when two or more columns match). The KSJ_COLUMNS definition is used only for the Plan's columns.
            scope: a31bScope(cat),
            files: a31bFiles(cat, c.entry),
            approxBytes: mib(sum(a31bZipsOf(cat).map(k => A31B_ZIPS[k][0]))),
            encoding: "shift_jis",
            columns: ksjColumns(b, { [`A31b_${cat}01`]: "integer" }),
            defaultTable: `jp_${c.table}_by_mesh`,
        }),
    ]
}

/** List of zip sizes (MB) -> bytes. */
const bytesOfZips = (zips: Record<string, number>) => Object.fromEntries(Object.entries(zips).map(([k, mb]) => [k, mib(mb)]))

// ------------------------------------------------------------------ Japan Post postal code data (KEN_ALL)

// Postal codes of addresses (one record per line, UTF-8 form). A CSV without a header, so columns are referred to by DuckDB column names (column00 ...).
const KEN_ALL_COLUMNS: { source: string, name: string, type: "text" | "integer" }[] = [
    { source: "column00", name: "municipality_code", type: "text" },
    { source: "column01", name: "old_postal_code", type: "text" },
    { source: "column02", name: "postal_code", type: "text" },
    { source: "column03", name: "prefecture_kana", type: "text" },
    { source: "column04", name: "municipality_kana", type: "text" },
    { source: "column05", name: "town_kana", type: "text" },
    { source: "column06", name: "prefecture_name", type: "text" },
    { source: "column07", name: "municipality_name", type: "text" },
    { source: "column08", name: "town_name", type: "text" },
    // Flags: one town area is represented by several postal codes; address numbers start per koaza; has chome; one postal code covers several town areas; update indicator; reason for change.
    { source: "column09", name: "town_has_multiple_postal_codes", type: "integer" },
    { source: "column10", name: "koaza_numbered", type: "integer" },
    { source: "column11", name: "has_chome", type: "integer" },
    { source: "column12", name: "postal_code_has_multiple_towns", type: "integer" },
    { source: "column13", name: "update_status", type: "integer" },
    { source: "column14", name: "change_reason", type: "integer" },
]

// ------------------------------------------------------------------ Address Base Registry (ABR)

// Distributor: https://dataset.address-br.digital.go.jp/. Files have fixed-form URLs and can be fetched without a login or consent screen.
// The latest edition is always published, so version is the date the definition was checked.
// Coordinates are only in the position reference (_pos) files (rep_lon, rep_lat; EPSG:6668. Part of the city blocks use EPSG:4612 (JGD2000), but PROJ without a grid
// gives the same values, so they are read as 6668).
const ABR_HOST = "data.address-br.digital.go.jp"
const ABR_BASE = `https://${ABR_HOST}`
const ABR_VERSION = "2026-10-06"
const ABR_SRID = 6668
const ABR_POSITION = ["rep_lon", "rep_lat"]

/** Files of one ABR dataset (nationwide). */
const abrAll = (dataset: string, part?: "pos"): ScenarioFileDef =>
    ({ url: `${ABR_BASE}/${dataset}/${dataset}_all.csv.zip`, entry: `${dataset}_all.csv`, ...(part ? { part } : {}) })
/**
 * Files of an ABR dataset per scope (prefecture (2 digits) or municipality (6 digits)). ifEmpty: "all" means that, when no scope is selected, all of the fixed list
 * (for datasets that exist only per prefecture, the whole country).
 */
const abrEach = (dataset: string, scope: "pref" | "city", options: { part?: "pos", ifEmpty?: "all" } = {}): ScenarioFileDef => ({
    url: `${ABR_BASE}/${dataset}/${scope}/${dataset}_${scope}{${scope}}.csv.zip`,
    entry: `${dataset}_${scope}{${scope}}.csv`,
    each: scope,
    ...(options.ifEmpty ? { ifEmpty: options.ifEmpty } : {}),
    ...(options.part ? { part: options.part } : {}),
})

type AbrColumn = { source: string, type: "text" | "date" }
const text = (...names: string[]): AbrColumn[] => names.map(source => ({ source, type: "text" }))
const dates = (...names: string[]): AbrColumn[] => names.map(source => ({ source, type: "date" }))

/** Town blocks (ABR columns -> column names as is; types). Prefecture and municipality rows go into the same table (missing columns are NULL). */
const ABR_TOWN_COLUMNS = [
    ...text("lg_code", "machiaza_id", "machiaza_type", "pref", "county", "city", "ward", "oaza_cho", "chome", "koaza", "rsdt_addr_flg"),
    // Reading (full-width katakana; some rows are empty because the source is municipal material; used for reading search in the search box).
    ...text("pref_kana", "city_kana", "ward_kana", "oaza_cho_kana", "chome_kana", "koaza_kana"),
    ...dates("efct_date", "ablt_date"),
]
const ABR_BLOCK_COLUMNS = [
    ...text("lg_code", "machiaza_id", "blk_id", "city", "ward", "oaza_cho", "chome", "koaza", "blk_num"),
    ...dates("efct_date", "ablt_date"),
]
const ABR_RESIDENCE_COLUMNS = [
    ...text("lg_code", "machiaza_id", "blk_id", "rsdt_id", "rsdt2_id", "blk_num", "rsdt_num", "rsdt_num2"),
    ...dates("efct_date", "ablt_date"),
]
/** Lot numbers (fude). The number is prc_num1 (banchi), prc_num2 (sub-number) and prc_num3. */
const ABR_PARCEL_COLUMNS = [
    ...text("lg_code", "machiaza_id", "prc_id", "prc_num1", "prc_num2", "prc_num3"),
    ...dates("efct_date", "ablt_date"),
]

const ABR_HINT = {
    ja_JP: "ジオコーディングには町字が必要です。住居表示の街区・住居を追加すると「◯番◯号」まで引けます（住居は全国で約 480 MB。都道府県を選べます）。",
    en_US: "Geocoding requires towns (choaza). Add residence-indication blocks and residences to resolve down to block and house numbers (residences are about 480 MB nationwide; you can choose prefectures).",
}

/** Shared by ABR (the body and the position reference are joined; everything is read as strings and typed per column; the coordinate is the representative point of the position reference). */
const abrScenario = (p: Pick<ScenarioDef, "id" | "title"> & {
    kind: NonNullable<ScenarioDef["provides"]>["reference"]
    defaultTable: string
    approxBytes: number
    files: ScenarioFileDef[]
    join: { keys: string[], columns: string[] }
    columns: AbrColumn[]
    city?: boolean
}): ScenarioDef => ({
    id: p.id,
    group: "jp.abr",
    title: p.title,
    hint: ABR_HINT,
    publisher: { ja_JP: "デジタル庁", en_US: "Digital Agency" },
    version: ABR_VERSION,
    licenseClass: "open",
    license: "公共データ利用規約（PDL1.0。CC BY 4.0 互換）",
    attribution: "「アドレス・ベース・レジストリ」（デジタル庁）（https://www.digital.go.jp/policies/base_registry_address）を加工して作成",
    homepage: "https://www.digital.go.jp/policies/base_registry_address",
    acquire: {
        hosts: [ABR_HOST],
        scopes: [p.city ? CITY_SCOPE : PREF_SCOPE],
        files: p.files,
        approxBytes: p.approxBytes,
    },
    plan: {
        format: "csv",
        encoding: "utf-8",
        header_rows: 1,
        columns: p.columns.map(c => ({ source: c.source, name: c.source, type: c.type })),
        geometry: { type: "xy", x: ABR_POSITION[0], y: ABR_POSITION[1], srid: ABR_SRID, column: "geom" },
        defaultTable: p.defaultTable,
        // The body and the position reference form a pair, so only automatic fetching for now.
        fileImportable: false,
        join: p.join,
        indexes: [["lg_code", "machiaza_id"]],
    },
    provides: { reference: p.kind },
})

export const JP_SCENARIOS: ScenarioDef[] = [
    {
        id: "jp.ksj.n03",
        title: { ja_JP: "行政区域（N03）", en_US: "Administrative areas (N03)" },
        ...ksj("N03", "行政区域", N03_VERSION, N03_VERSION.slice(0, 4)),
        columnPreset: KSJ_COLUMNS.n03,
        // Attributes N03_001, N03_004 and N03_007, and the geometry.
        detect: { columns: ["N03_001", "N03_004", "N03_007"], geometry: true },
        acquire: {
            hosts: ["nlftp.mlit.go.jp"],
            scopes: [PREF_SCOPE],
            files: [
                // The nationwide zip also holds the prefecture boundary (_prefecture) Shapefile, so point to the municipality one.
                { url: `${N03_BASE}/${N03_STEM}_GML.zip`, entry: `${N03_STEM}.shp`, onlyIfEmpty: "pref" },
                { url: `${N03_BASE}/${N03_STEM}_{pref}_GML.zip`, entry: `${N03_STEM}_{pref}.shp`, each: "pref" },
            ],
            approxBytes: 803_201_348,
        },
        plan: {
            format: "shapefile",
            columns: N03_COLUMNS.map(c => ({ source: c.source, name: c.name, type: "text" })),
            // JGD2011 lat/lon.
            geometry: { type: "native", column: "geom", srid: 6668 },
            // Features per island or detached part are merged into one row per code.
            dissolve: { by: N03_COLUMNS.map(c => c.source) },
            defaultTable: "jp_municipalities",
            fileImportable: true,
        },
        provides: { reference: "jp.municipality" },
    },
    {
        id: "jp.japanpost.ken_all",
        group: "jp.japanpost",
        title: { ja_JP: "郵便番号データ（KEN_ALL）", en_US: "Postal codes (KEN_ALL)" },
        publisher: { ja_JP: "日本郵便株式会社", en_US: "Japan Post Co., Ltd." },
        version: "2026-09-30",
        licenseClass: "open",
        license: "自由に利用可（日本郵便は郵便番号データの著作権を主張しない）",
        attribution: "郵便番号データ（日本郵便株式会社）",
        homepage: "https://www.post.japanpost.jp/zipcode/download.html",
        // 15 columns without a header; the 3rd is the 7-digit postal code.
        detect: {
            formats: ["csv"],
            columns: KEN_ALL_COLUMNS.map(c => c.source),
            columnCount: KEN_ALL_COLUMNS.length,
            values: { column02: "[0-9]{7}" },
        },
        acquire: {
            hosts: ["www.post.japanpost.jp"],
            files: [{ url: "https://www.post.japanpost.jp/service/search/zipcode/download/utf/zip/utf_ken_all.zip", entry: "utf_ken_all.csv" }],
            approxBytes: 2_135_514,
        },
        plan: {
            format: "csv",
            encoding: "utf-8",
            header_rows: 0,
            columns: KEN_ALL_COLUMNS.map(c => ({ source: c.source, name: c.name, type: c.type })),
            geometry: { type: "none" },
            defaultTable: "jp_postal_codes",
            fileImportable: true,
        },
        provides: { reference: "jp.postal" },
    },
    abrScenario({
        id: "jp.abr.town",
        kind: "jp.abr_town",
        title: { ja_JP: "町字", en_US: "Towns (choaza)" },
        defaultTable: "jp_abr_towns",
        approxBytes: 15_600_000,
        columns: ABR_TOWN_COLUMNS,
        // Town blocks have both nationwide and per-prefecture files, and the position reference exists only per prefecture. The prefecture and municipality rows (small even nationwide) are always nationwide.
        files: [
            { ...abrAll("mt_town"), onlyIfEmpty: "pref" },
            abrEach("mt_town", "pref"),
            abrAll("mt_city"),
            abrAll("mt_pref"),
            abrEach("mt_town_pos", "pref", { part: "pos", ifEmpty: "all" }),
            abrAll("mt_city_pos", "pos"),
            abrAll("mt_pref_pos", "pos"),
        ],
        join: { keys: ["lg_code", "machiaza_id"], columns: ABR_POSITION },
    }),
    abrScenario({
        id: "jp.abr.block",
        kind: "jp.abr_block",
        title: { ja_JP: "住居表示の街区", en_US: "Residence-indication blocks" },
        defaultTable: "jp_abr_blocks",
        approxBytes: 23_000_000,
        columns: ABR_BLOCK_COLUMNS,
        files: [abrEach("mt_rsdtdsp_blk", "pref", { ifEmpty: "all" }), abrEach("mt_rsdtdsp_blk_pos", "pref", { part: "pos", ifEmpty: "all" })],
        join: { keys: ["lg_code", "machiaza_id", "blk_id"], columns: ABR_POSITION },
    }),
    abrScenario({
        id: "jp.abr.residence",
        kind: "jp.abr_residence",
        title: { ja_JP: "住居表示の住居", en_US: "Residence-indication residences" },
        defaultTable: "jp_abr_residences",
        approxBytes: 478_000_000,
        columns: ABR_RESIDENCE_COLUMNS,
        files: [abrEach("mt_rsdtdsp_rsdt", "pref", { ifEmpty: "all" }), abrEach("mt_rsdtdsp_rsdt_pos", "pref", { part: "pos", ifEmpty: "all" })],
        join: { keys: ["lg_code", "machiaza_id", "blk_id", "rsdt_id", "rsdt2_id"], columns: ABR_POSITION },
    }),
    // Lot numbers (not used by default; an optional route). Per-municipality files only (Tottori City: body 3.6 MB, 550 thousand lots).
    // The representative point exists for only some lots (a quarter in Tottori City). The terms of the Ministry of Justice registry map data also apply (notes that must be inherited are in the notices).
    abrScenario({
        id: "jp.abr.parcel",
        kind: "jp.abr_parcel",
        title: { ja_JP: "地番", en_US: "Parcels" },
        defaultTable: "jp_abr_parcels",
        approxBytes: 2_900_000_000,
        columns: ABR_PARCEL_COLUMNS,
        city: true,
        files: [abrEach("mt_parcel", "city"), abrEach("mt_parcel_pos", "city", { part: "pos" })],
        join: { keys: ["lg_code", "machiaza_id", "prc_id"], columns: ABR_POSITION },
    }),
    // ---------------------------------------------------------------- Automatic fetching of National Land Numerical Information (the first group)
    // Railways: one zip has the line (RailroadSection) and station (Station) layers, in Shift-JIS/ and UTF-8/ under the same names, so point to the UTF-8 side.
    // The column preset (matched against column names of a file the user hands over) puts n02, which includes the station columns, on the line side (matched by column names, so only one).
    ksjAcquired({
        id: "jp.ksj.n02",
        code: "N02", name: "鉄道", version: "2025", year: "2025",
        title: { ja_JP: "鉄道 路線（N02）", en_US: "Railway lines (N02)" },
        columnPreset: KSJ_COLUMNS.n02,
        files: [{ url: `${KSJ_DATA}/N02/N02-25/N02-25_GML.zip`, entry: "N02-25_GML/UTF-8/N02-25_RailroadSection.shp" }],
        approxBytes: 14_903_774,
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.n02, {}, ["N02_001", "N02_002", "N02_003", "N02_004"]),
        defaultTable: "jp_railway_lines",
    }),
    ksjAcquired({
        id: "jp.ksj.n02_station",
        code: "N02", name: "鉄道", version: "2025", year: "2025",
        title: { ja_JP: "鉄道 駅（N02）", en_US: "Railway stations (N02)" },
        hint: { ja_JP: "駅は線（ホームの範囲）で入っています。", en_US: "Stations are lines (the extent of the platforms)." },
        files: [{ url: `${KSJ_DATA}/N02/N02-25/N02-25_GML.zip`, entry: "N02-25_GML/UTF-8/N02-25_Station.shp" }],
        approxBytes: 14_903_774,
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.n02),
        defaultTable: "jp_railway_stations",
    }),
    // Bus stops: many route columns (35 pairs P11_003_01 to 35 and P11_004_01 to 35; the same in every prefecture in the 2022 edition), and the number of pairs may change by edition, so
    // columns are not written (files are UNIONed by column name and missing columns are NULL). The nationwide zip is a nest of prefecture zips, so prefecture files are fetched
    // (all 47 when none is selected). The route columns are wide, and Tokyo's DBF is 229 MB when expanded.
    ksjAcquired({
        id: "jp.ksj.p11",
        code: "P11", name: "バス停留所", version: "2022", year: "2022",
        title: { ja_JP: "バス停留所（P11）", en_US: "Bus stops (P11)" },
        columnPreset: KSJ_COLUMNS.p11,
        scope: true,
        files: [{ url: `${KSJ_DATA}/P11/P11-22/P11-22_{pref}_SHP.zip`, entry: "P11-22_{pref}_SHP/P11-22_{pref}.shp", each: "pref", ifEmpty: "all" }],
        approxBytes: 43_531_516,
        encoding: "shift_jis",
        defaultTable: "jp_bus_stops",
    }),
    // Bus routes: columns are not written, as with P11 (few columns). The nationwide zip is 143 MB (it also has GeoJSON, but only the .shp sets are expanded).
    ksjAcquired({
        id: "jp.ksj.n07",
        code: "N07", name: "バスルート", version: "2022", year: "2022",
        title: { ja_JP: "バスルート（N07）", en_US: "Bus routes (N07)" },
        scope: true,
        files: [
            { url: `${KSJ_DATA}/N07/N07-22/N07-22_SHP.zip`, entry: "N07-22_SHP/N07-22.shp", onlyIfEmpty: "pref" },
            { url: `${KSJ_DATA}/N07/N07-22/N07-22_{pref}_SHP.zip`, entry: "N07-22_{pref}_SHP/N07-22_{pref}.shp", each: "pref" },
        ],
        approxBytes: 142_690_972,
        encoding: "shift_jis",
        defaultTable: "jp_bus_routes",
    }),
    // Schools: only 5 prefectures (08, 09, 23, 27, 33) have a different inner layout in the prefecture files, so only the nationwide one (5.4 MB) is fetched.
    ksjAcquired({
        id: "jp.ksj.p29",
        code: "P29", name: "学校", version: "2023", year: "2023",
        title: { ja_JP: "学校（P29）", en_US: "Schools (P29)" },
        columnPreset: KSJ_COLUMNS.p29,
        files: [{ url: `${KSJ_DATA}/P29/P29-23/P29-23_GML.zip`, entry: "P29-23_GML/P29-23.shp" }],
        approxBytes: 5_443_235,
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.p29),
        defaultTable: "jp_schools",
    }),
    // Medical institutions: the DBF LDID is 0 and the contents are Shift_JIS (no .cpg). The path separator inside prefecture zips is `\` (the core reads it as /).
    ksjAcquired({
        id: "jp.ksj.p04",
        code: "P04", name: "医療機関", version: "2020", year: "2020",
        title: { ja_JP: "医療機関（P04）", en_US: "Medical institutions (P04)" },
        columnPreset: KSJ_COLUMNS.p04,
        scope: true,
        files: [
            { url: `${KSJ_DATA}/P04/P04-20/P04-20_GML.zip`, entry: "P04-20_GML/P04-20.shp", onlyIfEmpty: "pref" },
            { url: `${KSJ_DATA}/P04/P04-20/P04-20_{pref}_GML.zip`, entry: "P04-20_{pref}_GML/P04-20_{pref}.shp", each: "pref" },
        ],
        approxBytes: 29_012_377,
        encoding: "shift_jis",
        columns: ksjColumns(KSJ_COLUMNS.p04, { P04_008: "integer" }),
        defaultTable: "jp_medical_institutions",
    }),
    // Municipal offices and public meeting facilities: the nationwide zip is a nest of prefecture zips, so prefecture files are fetched (all 47 when none is selected).
    ksjAcquired({
        id: "jp.ksj.p05",
        code: "P05", name: "市町村役場等及び公的集会施設", version: "2022", year: "2022",
        title: { ja_JP: "市町村役場等及び公的集会施設（P05）", en_US: "Municipal offices and public halls (P05)" },
        columnPreset: KSJ_COLUMNS.p05,
        scope: true,
        files: [{ url: `${KSJ_DATA}/P05/P05-22/P05-22_{pref}_GML.zip`, entry: "P05-22_{pref}.shp", each: "pref", ifEmpty: "all" }],
        approxBytes: 8_452_031,
        encoding: "shift_jis",
        columns: ksjColumns(KSJ_COLUMNS.p05),
        defaultTable: "jp_public_offices",
    }),
    // Station passenger counts (fiscal 2024 data; the year in the file name is 25, off by one). The station lines carry per-year passenger count columns (61 columns), so columns are not written.
    ksjAcquired({
        id: "jp.ksj.s12",
        code: "S12", name: "駅別乗降客数", version: "2024", year: "2024",
        title: { ja_JP: "駅別乗降客数（S12）", en_US: "Passengers by station (S12)" },
        files: [{ url: `${KSJ_DATA}/S12/S12-25/S12-25_GML.zip`, entry: "S12-25_GML/UTF-8/S12-25_NumberOfPassengers.shp" }],
        approxBytes: 6_913_743,
        encoding: "utf-8",
        defaultTable: "jp_station_passengers",
        columnLabels: S12_COLUMN_LABELS,
        columnGroups: S12_COLUMN_GROUPS,
    }),
    // Lakes and marshes (2005; JGD2000 with no .prj). Commercial use allowed.
    ksjAcquired({
        id: "jp.ksj.w09",
        code: "W09", name: "湖沼", version: "2005", year: "2005", licenseClass: "commercial_ok",
        title: { ja_JP: "湖沼（W09）", en_US: "Lakes (W09)" },
        columnPreset: KSJ_COLUMNS.w09,
        files: [{ url: `${KSJ_DATA}/W09/W09-05/W09-05_GML.zip`, entry: "W09-05-g_Lake.shp" }],
        approxBytes: 8_082_201,
        encoding: "shift_jis",
        srid: 4612,
        columns: ksjColumns(KSJ_COLUMNS.w09, { W09_003: "integer", W09_004: "integer" }),
        defaultTable: "jp_lakes",
    }),
    // Rivers (2006 to 2009; JGD2000). Non-commercial (copies cannot be redistributed); the sample for that. The stream layer. The edition year and inner layout differ per prefecture, so
    // files are split with only. There is no nationwide file (all 47 when none is selected).
    ksjAcquired({
        id: "jp.ksj.w05",
        code: "W05", name: "河川", version: "2006-2009", year: "", page: "W05", licenseClass: "noncommercial",
        title: { ja_JP: "河川（W05）", en_US: "Rivers (W05)" },
        scope: true,
        files: W05_FILES,
        approxBytes: 310_323_061,
        encoding: "shift_jis",
        srid: 4612,
        defaultTable: "jp_rivers",
    }),
    // Sediment Disaster Warning Areas (2025 edition, polygon layer). CC BY 4.0 (partly restricted): six prefectures are published with conditions (license of the scope value). Not usable as the basis of
    // important matter explanations under the Real Estate Transaction Act. The nationwide zip bundles per-prefecture Shapefiles, so prefecture files are fetched (all 47 when none is selected; 672 MB).
    ksjAcquired({
        id: "jp.ksj.a33",
        code: "A33", name: "土砂災害警戒区域", version: "2025", year: "2025", licenseClass: "partial",
        title: { ja_JP: "土砂災害警戒区域（A33）", en_US: "Sediment disaster hazard areas (A33)" },
        hint: {
            ja_JP: "概略の位置を示す参考図で、法的図書ではありません（宅地建物取引業法の重要事項説明などの根拠には使えません）。神奈川・京都・和歌山・鳥取・広島・長崎は条件付きの公開です。",
            en_US: "Approximate reference map, not a legal document (not usable as grounds for real-estate disclosure). Kanagawa, Kyoto, Wakayama, Tottori, Hiroshima and Nagasaki are published with conditions.",
        },
        columnPreset: KSJ_COLUMNS.a33,
        scope: A33_PREF_SCOPE,
        files: [{ url: `${KSJ_DATA}/A33/A33-25/A33-25_{pref}_SHP.zip`, entry: "A33-25_{pref}Polygon.shp", each: "pref", ifEmpty: "all" }],
        approxBytes: 671_552_250,
        // No .cpg and LDID is 0 or 0x13. The contents are Shift_JIS (the first rows may be alphanumeric only, so it was checked by reading further).
        encoding: "shift_jis",
        columns: ksjColumns(KSJ_COLUMNS.a33, { A33_007: "date" }),
        defaultTable: "jp_sediment_hazard_areas",
    }),
    // Future population grid square estimate (1 km; Reiwa 6 estimate). Many year and age columns, so columns are not written. The nationwide zip is a nest of prefecture zips.
    ksjAcquired({
        id: "jp.ksj.mesh1000r6",
        code: "m1kr6", name: "1kmメッシュ別将来推計人口（R6国政局推計）", version: "2024", year: "2024", page: "mesh1000r6",
        title: { ja_JP: "将来推計人口 1 km メッシュ（R6 推計）", en_US: "Projected population, 1 km mesh (2024)" },
        scope: true,
        files: [{ url: `${KSJ_DATA}/m1kr6/m1kr6-24/1km_mesh_2024_{pref}_SHP.zip`, entry: "1km_mesh_2024_{pref}_SHP/1km_mesh_2024_{pref}.shp", each: "pref", ifEmpty: "all" }],
        approxBytes: 145_154_361,
        encoding: "utf-8",
        defaultTable: "jp_population_projection_1km",
        columnLabels: MESH_PROJECTION_COLUMN_LABELS,
        columnGroups: MESH_PROJECTION_COLUMN_GROUPS,
    }),
    // Land price publication and prefectural land price survey (updated yearly): 140 or more columns (past prices, use, front road, ...), so columns are not written.
    ksjAcquired({
        id: "jp.ksj.l01",
        code: "L01", name: "地価公示", version: "2026", year: "2026",
        title: { ja_JP: "地価公示（L01）", en_US: "Official land prices (L01)" },
        scope: true,
        files: [
            { url: `${KSJ_DATA}/L01/L01-26/L01-26_GML.zip`, entry: "L01-26_GML/L01-26.shp", onlyIfEmpty: "pref" },
            { url: `${KSJ_DATA}/L01/L01-26/L01-26_{pref}_GML.zip`, entry: "L01-26_{pref}_GML/L01-26_{pref}.shp", each: "pref" },
        ],
        approxBytes: 20_898_568,
        encoding: "shift_jis",
        defaultTable: "jp_land_prices",
    }),
    ksjAcquired({
        id: "jp.ksj.l02",
        code: "L02", name: "都道府県地価調査", version: "2026", year: "2026",
        title: { ja_JP: "都道府県地価調査（L02）", en_US: "Prefectural land price survey (L02)" },
        scope: true,
        files: [
            { url: `${KSJ_DATA}/L02/L02-26/L02-26_GML.zip`, entry: "L02-26.shp", onlyIfEmpty: "pref" },
            { url: `${KSJ_DATA}/L02/L02-26/L02-26_{pref}_GML.zip`, entry: "L02-26_{pref}.shp", each: "pref" },
        ],
        approxBytes: 17_753_493,
        encoding: "shift_jis",
        defaultTable: "jp_prefectural_land_prices",
    }),
    // Densely Inhabited Districts (2020 Population Census). The nationwide file is `_00_DID`.
    ksjAcquired({
        id: "jp.ksj.a16",
        code: "A16", name: "人口集中地区", version: "2020", year: "2020", licenseClass: "commercial_ok",
        title: { ja_JP: "人口集中地区（A16）", en_US: "Densely inhabited districts (A16)" },
        columnPreset: KSJ_COLUMNS.a16,
        scope: true,
        files: [
            { url: `${KSJ_DATA}/A16/A16-20/A16-20_GML.zip`, entry: "A16-20_00_DID.shp", onlyIfEmpty: "pref" },
            { url: `${KSJ_DATA}/A16/A16-20/A16-20_{pref}_GML.zip`, entry: "A16-20_{pref}_DID.shp", each: "pref" },
        ],
        approxBytes: 48_051_270,
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.a16, {
            A16_004: "integer", A16_005: "integer", A16_006: "double precision", A16_007: "integer", A16_008: "double precision",
            A16_009: "double precision", A16_010: "double precision", A16_011: "integer", A16_012: "integer", A16_013: "integer", A16_014: "integer",
        }),
        defaultTable: "jp_densely_inhabited_districts",
    }),
    // Urban areas (2018 edition. CC BY 4.0; earlier editions are non-commercial): a prefecture zip is split into per-municipality Shapefiles (`<municipality code>_<name>.shp`;
    // names are Shift_JIS), so all under shp_file/ are taken with `*` in entry. Attributes are numeric only (the encoding has no effect).
    ksjAcquired({
        id: "jp.ksj.a09",
        // The description page is KsjTmplt-A09.html with no year (KsjTmplt-A09-2018.html is 404).
        code: "A09", name: "都市地域", version: "2018", year: "2018", page: "A09",
        title: { ja_JP: "都市地域（A09）", en_US: "Urban areas (A09)" },
        hint: {
            ja_JP: "市街化区域・市街化調整区域・その他用途地域・用途未設定の面です（2018 年度）。愛知県は配布されていません。",
            en_US: "Urbanization promotion / control areas, other use districts and unzoned areas (2018). Aichi is not distributed.",
        },
        columnPreset: KSJ_COLUMNS.a09,
        scope: A09_PREF_SCOPE,
        files: [{ url: `${KSJ_DATA}/A09/A09-18/A09-18_{pref}_GML.zip`, entry: "A09-18_{pref}_GML/shp_file/*.shp", each: "pref", ifEmpty: "all" }],
        approxBytes: 209_901_534,
        encoding: "shift_jis",
        columns: ksjColumns(KSJ_COLUMNS.a09, { prefec_cd: "integer", area_cd: "integer", layer_no: "integer" }),
        defaultTable: "jp_urban_areas",
    }),
    // Airports: the airport area layer (Airport). Reference points, terminal buildings and survey contents are other layers (the related columns C28_101 to 104 are not imported).
    ksjAcquired({
        id: "jp.ksj.c28",
        code: "C28", name: "空港", version: "2021", year: "2021", licenseClass: "commercial_ok",
        title: { ja_JP: "空港（C28）", en_US: "Airports (C28)" },
        columnPreset: KSJ_COLUMNS.c28,
        files: [{ url: `${KSJ_DATA}/C28/C28-21/C28-21_GML.zip`, entry: "UTF-8/C28-21_Airport.shp" }],
        approxBytes: 713_372,
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.c28),
        defaultTable: "jp_airports",
    }),
    // ---------------------------------------------------------------- Regional development bureau and primary grid square scopes
    // Flood inundation assumed areas (2025 edition; CC BY 4.0): per category (planned scale, maximum assumed scale, inundation duration, house collapse flood areas),
    // per river (A31a) and per primary grid square (A31b). Both zips bundle all categories, and the folder of the category is taken with `*`.
    ...A31_CATEGORY_IDS.flatMap(a31Scenarios),
    // Detailed land use grid squares (100 m; 2021 edition, JGD2011). .prj exists, .cpg does not, but the attributes are alphanumeric only.
    ksjAcquired({
        id: "jp.ksj.l03b",
        code: "L03-b", name: "土地利用細分メッシュ", version: "2021", year: "2021",
        title: { ja_JP: "土地利用細分メッシュ 100 m（L03-b）", en_US: "Land use subdivision mesh, 100 m (L03-b)" },
        hint: {
            ja_JP: "100 m 四方の面ごとに土地利用の種別（田・森林・建物用地など）が入っています。1 次メッシュ 1 つで約 63 万の面です。",
            en_US: "Each 100 m square has a land use class (paddy, forest, building land, …). One primary mesh cell has about 630,000 squares.",
        },
        columnPreset: KSJ_COLUMNS.l03b,
        scope: mesh1Scope(bytesOfZips(L03B_ZIPS)),
        files: [
            {
                url: `${KSJ_DATA}/L03-b/L03-b-21/L03-b-21_{mesh}-jgd2011_GML.zip`, entry: "L03-b-21_{mesh}.shp", each: "mesh", ifEmpty: "all",
                only: Object.keys(L03B_ZIPS).filter(m => !L03B_IN_DIR.includes(m)),
            },
            // Only 8 (part of Kanto) are under a folder named after the zip (the separator is `\`).
            { url: `${KSJ_DATA}/L03-b/L03-b-21/L03-b-21_{mesh}-jgd2011_GML.zip`, entry: "L03-b-21_{mesh}-jgd2011_GML/L03-b-21_{mesh}.shp", each: "mesh", ifEmpty: "all", only: L03B_IN_DIR },
        ],
        approxBytes: mib(sum(Object.values(L03B_ZIPS))),
        encoding: "shift_jis",
        columns: ksjColumns(KSJ_COLUMNS.l03b),
        defaultTable: "jp_land_use_100m",
    }),
    // Roads (2024 edition; the road centerline of the Digital Japan Basic Map). .cpg is UTF-8.
    ksjAcquired({
        id: "jp.ksj.n13",
        code: "N13", name: "道路", version: "2024", year: "2024",
        title: { ja_JP: "道路（N13）", en_US: "Roads (N13)" },
        hint: {
            ja_JP: "電子国土基本図（地図情報）の道路中心線です。都市部の 1 次メッシュは 1 つで約 200 万本の線になります（東京の 5339 で 194 万本）。",
            en_US: "Road centerlines of the Digital Japan Basic Map. An urban primary mesh cell has about two million lines (1.94 million in 5339, Tokyo).",
        },
        columnPreset: KSJ_COLUMNS.n13,
        scope: mesh1Scope(bytesOfZips(N13_ZIPS)),
        files: [{ url: `${KSJ_DATA}/N13/N13-24/N13-24_{mesh}_SHP.zip`, entry: "N13-24_{mesh}_SHP/N13-24_{mesh}.shp", each: "mesh", ifEmpty: "all" }],
        approxBytes: mib(sum(Object.values(N13_ZIPS))),
        encoding: "utf-8",
        columns: ksjColumns(KSJ_COLUMNS.n13, { N13_001: "date", N13_005: "integer" }),
        defaultTable: "jp_roads",
    }),
]
