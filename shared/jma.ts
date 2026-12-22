// Scenarios for the Japan Meteorological Agency (JMA) forecast area GIS data: Shapefiles of the areas that the codes of JMA disaster prevention XML point to.
// Available at a fixed URL without login (one zip for all of Japan; no scope).
//
// Behavior confirmed against the real service (the distribution page, plus the end-of-zip listing and the whole .dbf and only the head of the .shp of all 19 zips, read with Range):
// - A zip contains exactly one .shp / .shx / .dbf set (no .prj or .cpg; the page says it is in the world geodetic system (JGD2011) -> 6668).
// - **.dbf is UTF-8** (LDID is 0). The confirmed encoding is written in the Plan (same as National Land Numerical Information).
// - Names inside the zip are Japanese; zips up to 2025 are Shift_JIS (no UTF-8 flag), and 2026 zips are UTF-8 under a folder.
//   In Shift_JIS the second byte of one character is 0x5C (backslash), so the name is not written and the entry is taken with `*.shp` (there is only one; same as the Tokamachi city case in A09).
// - Coastlines are detailed: .shp alone is 140 to 760 MB (14 to 2,059 rows). Only the tsunami forecast areas are lines (coastlines); the others are polygons.
// - Some rows have an empty code (places not in any forecast area: islands of the Northern Territories, uninhabited islands, reclaimed land with no assignment; only the name is set;
//   tsunami forecast areas use "unassigned 1" to "unassigned 4" with code 0). Apart from these, codes do not overlap (one code per row).
// - The date at the head of the file name is the version. A new version changes the URL (old versions stay listed for a while: weather warnings have three, 20241025, 20260114 and 20260226). Only the latest is kept.
//
// SECURITY (SSRF): acquire.hosts is only www.data.jma.go.jp. There is no scope, so the URL is only the fixed strings below. When changing: keep the host list and the fixed URL.
import type { ScenarioDef, ScenarioGroupDef } from "kazamap-plugin-api"

export const JP_JMA_SCENARIO_GROUPS: ScenarioGroupDef[] = [
    { id: "jp.jma", label: { ja_JP: "気象庁", en_US: "Japan Meteorological Agency" } },
]

const JMA_HOST = "www.data.jma.go.jp"
const JMA_PAGE = `https://${JMA_HOST}/developer/gis.html`
const JMA_DATA = `https://${JMA_HOST}/developer/gis`

type JmaColumn = { source: string, name: string, type: "text" }
/** Distributor column name -> table column name (words are separated with "_"; same as other scenarios). */
const JMA_COLUMN_NAMES: Record<string, string> = { namekana: "name_kana", regioncode: "region_code", regionname: "region_name" }
const text = (...sources: string[]): JmaColumn[] => sources.map(source => ({ source, name: JMA_COLUMN_NAMES[source] ?? source, type: "text" }))

/** Attribute sets (as in the distributor's data definition gis_data.xlsx; the arguments are the distributor's column names). */
const JMA_COLUMNS = {
    /** Code value and XML name. */
    code: text("code", "name"),
    /** Code value, name and furigana (reading). */
    kana: text("code", "name", "namekana"),
    /** Municipalities etc.: code value (7 digits), XML name (prefecture + municipality, e.g. Tokyo Minato Ward), name (municipality only) and furigana. */
    region: text("regioncode", "regionname", "name", "namekana"),
}

/** Meteorological Service Act (restrictions by individual laws in the JMA website terms of use; https://www.jma.go.jp/jma/kishou/info/coment.html ). */
const JMA_FORECAST_ACT_NOTICE = {
    ja_JP: "予報・警報を発表する単位の区域の形で、予報・警報そのものではありません。予報の業務を行うには気象業務法第 17 条の許可が要り、"
        + "警報は気象庁以外の者が出すことを同法第 23 条が制限しています。気象庁の発表と紛らわしい見せ方をしないでください（https://www.jma.go.jp/jma/kishou/info/coment.html ）。",
    en_US: "These are the shapes of the areas for which forecasts and warnings are issued, not forecasts or warnings themselves. Issuing forecasts as a business requires a license "
        + "(Meteorological Service Act, Article 17) and warnings by anyone other than the JMA are restricted (Article 23). Do not present derived content as if issued by the JMA.",
}
/** Note on the distribution page (made with the approval of the Director General of GSI, using GSI maps). */
const JMA_GSI_NOTICE = {
    ja_JP: "国土地理院長の承認を得て、同院発行の数値地図 25000（空間データ基盤）・数値地図（国土基本情報）・電子国土基本図（地図情報）を使って作られています"
        + `（承認番号は配布元のページ ${JMA_PAGE} ）。`,
    en_US: `Made using maps published by the Geospatial Information Authority of Japan with its approval (approval numbers are on the publisher's page ${JMA_PAGE} ).`,
}

/**
 * One forecast area GIS dataset. file is the zip name (the head date is the version), bytes is the zip size (Content-Length of HEAD), name is the distributor's name (goes into the attribution).
 * hint describes the dataset (put before the shared notes).
 */
const jma = (p: {
    id: string, file: string, bytes: number, name: string, title: ScenarioDef["title"], hint: ScenarioDef["hint"],
    columns: JmaColumn[], defaultTable: string,
}): ScenarioDef => {
    const date = p.file.slice(0, 8)
    return {
        id: `jp.jma.${p.id}`,
        group: "jp.jma",
        title: p.title,
        hint: {
            ja_JP: `${p.hint?.ja_JP ?? ""}コードは気象庁防災情報 XML のコードです（コードが空か 0 の行は、予報区に入っていない島・埋立地などです）。海岸線が細かく、取り込みに時間が掛かります。`,
            en_US: `${p.hint?.en_US ?? ""}Codes are those of the JMA disaster information XML (rows with an empty or 0 code are islands, reclaimed land etc. outside the forecast areas). Coastlines are very detailed, so the import takes time.`,
        },
        publisher: { ja_JP: "気象庁", en_US: "Japan Meteorological Agency" },
        version: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
        licenseClass: "open",
        license: "気象庁ホームページの利用規約（公共データ利用規約 第1.0版（PDL1.0）に準拠。CC BY 4.0 互換）。気象業務法による利用の制約がある https://www.jma.go.jp/jma/kishou/info/coment.html",
        attribution: `気象庁「予報区等GISデータ（${p.name}）」（${JMA_PAGE}）を加工して作成`,
        homepage: JMA_PAGE,
        notices: [JMA_FORECAST_ACT_NOTICE, JMA_GSI_NOTICE],
        acquire: {
            hosts: [JMA_HOST],
            // There is exactly one .shp in the zip. Its name (Japanese; Shift_JIS in old zips) is not written.
            files: [{ url: `${JMA_DATA}/${p.file}`, entry: "*.shp" }],
            approxBytes: p.bytes,
        },
        plan: {
            format: "shapefile",
            // No .cpg and LDID is 0, but the contents are UTF-8.
            encoding: "utf-8",
            columns: p.columns,
            // No .prj. The distribution page says it is made in the world geodetic system (JGD2011).
            geometry: { type: "native", column: "geom", srid: 6668 },
            defaultTable: p.defaultTable,
            fileImportable: true,
            indexes: [[p.columns[0].name]],
        },
    }
}

/** Common hint for municipalities etc. (the way areas are divided differs per type of information: some municipalities are announced split). */
const CITY_HINT = {
    ja_JP: "region_code は 7 桁（頭の 5 桁が市区町村コード）、region_name は「東京都港区」の形、name は「港区」の形です。",
    en_US: "region_code has 7 digits (the first 5 are the municipality code); region_name is like \"東京都港区\" and name like \"港区\". ",
}

export const JP_JMA_SCENARIOS: ScenarioDef[] = [
    // ---------------------------------------------------------------- Weather forecast and weather warning areas (larger first)
    jma({
        id: "forecast_regions", file: "20190125_AreaForecast_GIS.zip", bytes: 492_380_745, name: "全国・地方予報区等",
        title: { ja_JP: "気象庁 全国・地方予報区等", en_US: "JMA national and regional forecast areas" },
        hint: {
            ja_JP: "全国・地方予報区（北海道地方・東北地方…）と、地方をまとめた区域・分けた区域です（67 行。区域が重なります）。",
            en_US: "The national area, regional forecast areas and their groupings / subdivisions (67 rows; areas overlap). ",
        },
        columns: JMA_COLUMNS.code, defaultTable: "jp_jma_forecast_regions",
    }),
    jma({
        id: "forecast_prefectures", file: "20190125_AreaForecastLocalM_prefecture_GIS.zip", bytes: 99_811_014, name: "府県予報区等",
        title: { ja_JP: "気象庁 府県予報区等", en_US: "JMA prefectural forecast areas" },
        hint: {
            ja_JP: "府県予報区（都府県と、北海道・沖縄県を分けた地方。64 行）です。",
            en_US: "Prefectural forecast areas (prefectures, with Hokkaido and Okinawa divided; 64 rows). ",
        },
        columns: JMA_COLUMNS.code, defaultTable: "jp_jma_forecast_prefectures",
    }),
    jma({
        id: "forecast_primary_subdivisions", file: "20190125_AreaForecastLocalM_1saibun_GIS.zip", bytes: 105_851_810, name: "一次細分区域等",
        title: { ja_JP: "気象庁 一次細分区域等", en_US: "JMA primary subdivision areas" },
        hint: {
            ja_JP: "天気予報を発表する単位の区域（「東京地方」など。143 行）です。",
            en_US: "The areas for which weather forecasts are issued (143 rows). ",
        },
        columns: JMA_COLUMNS.code, defaultTable: "jp_jma_forecast_primary_subdivisions",
    }),
    jma({
        id: "forecast_municipality_groups", file: "20230517_AreaForecastLocalM_matome_GIS.zip", bytes: 120_107_451, name: "市町村等をまとめた地域等",
        title: { ja_JP: "気象庁 市町村等をまとめた地域等", en_US: "JMA groups of municipalities" },
        hint: {
            ja_JP: "警報・注意報の発表で市町村等をまとめて呼ぶ地域（「２３区東部」など。384 行）です。",
            en_US: "Groups of municipalities used when announcing warnings and advisories (384 rows). ",
        },
        columns: JMA_COLUMNS.code, defaultTable: "jp_jma_forecast_municipality_groups",
    }),
    // ---------------------------------------------------------------- Municipalities etc. (per type of information)
    jma({
        id: "municipalities_weather", file: "20260226_AreaInformationCity_weather_GIS.zip", bytes: 153_789_367, name: "市町村等（気象警報等）",
        title: { ja_JP: "気象庁 市町村等（気象警報等）", en_US: "JMA municipalities (weather warnings)" },
        hint: {
            ja_JP: `気象警報・注意報を発表する単位の区域（1,821 行）です。${CITY_HINT.ja_JP}`,
            en_US: `The areas for which weather warnings and advisories are issued (1,821 rows). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_weather",
    }),
    jma({
        id: "municipalities_landslide", file: "20260114_AreaInformationCity_landslide_GIS.zip", bytes: 154_134_910, name: "市町村等（土砂災害警戒情報）",
        title: { ja_JP: "気象庁 市町村等（土砂災害警戒情報）", en_US: "JMA municipalities (landslide alert information)" },
        hint: {
            ja_JP: `土砂災害警戒情報を発表する単位の区域（1,879 行）です。${CITY_HINT.ja_JP}`,
            en_US: `The areas for which landslide alert information is issued (1,879 rows). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_landslide",
    }),
    jma({
        id: "municipalities_river", file: "20241025_AreaInformationCity_river_GIS.zip", bytes: 152_166_880, name: "市町村等（指定河川洪水予報）",
        title: { ja_JP: "気象庁 市町村等（指定河川洪水予報）", en_US: "JMA municipalities (designated river flood forecasts)" },
        hint: {
            ja_JP: `指定河川洪水予報で使う市町村等の区域（1,757 行）です。${CITY_HINT.ja_JP}`,
            en_US: `Municipal areas used in designated river flood forecasts (1,757 rows). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_river",
    }),
    jma({
        id: "municipalities_risk", file: "20241025_AreaInformationCity_risk_GIS.zip", bytes: 161_648_365, name: "市町村等（大雨危険度）",
        title: { ja_JP: "気象庁 市町村等（大雨危険度）", en_US: "JMA municipalities (heavy rain risk)" },
        hint: {
            ja_JP: `大雨危険度の通知で使う市町村等の区域（2,059 行。政令指定都市は区ごと）です。${CITY_HINT.ja_JP}`,
            en_US: `Municipal areas used for heavy rain risk levels (2,059 rows; wards for designated cities). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_risk",
    }),
    jma({
        id: "municipalities_quake", file: "20241128_AreaInformationCity_quake_GIS.zip", bytes: 153_820_798, name: "市町村等（地震津波関係）",
        title: { ja_JP: "気象庁 市町村等（地震津波関係）", en_US: "JMA municipalities (earthquake and tsunami)" },
        hint: {
            ja_JP: `地震・津波の情報で使う市町村等の区域（1,910 行。政令指定都市は区ごと）です。${CITY_HINT.ja_JP}`,
            en_US: `Municipal areas used in earthquake and tsunami information (1,910 rows; wards for designated cities). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_quake",
    }),
    jma({
        id: "municipalities_volcano", file: "20241226_AreaInformationCity_volcano_GIS.zip", bytes: 152_370_886, name: "市町村等（火山関係）",
        title: { ja_JP: "気象庁 市町村等（火山関係）", en_US: "JMA municipalities (volcano)" },
        hint: {
            ja_JP: `火山の情報で使う市町村等の区域（1,758 行）です。${CITY_HINT.ja_JP}`,
            en_US: `Municipal areas used in volcanic information (1,758 rows). ${CITY_HINT.en_US}`,
        },
        columns: JMA_COLUMNS.region, defaultTable: "jp_jma_municipalities_volcano",
    }),
    // ---------------------------------------------------------------- Sea, earthquake and tsunami
    jma({
        id: "marine_regions", file: "20190125_AreaMarineAJ_GIS.zip", bytes: 107_563_396, name: "地方海上予報区",
        title: { ja_JP: "気象庁 地方海上予報区", en_US: "JMA regional marine forecast areas" },
        hint: {
            ja_JP: "地方海上予報・警報の海域（48 行）です。",
            en_US: "Sea areas of regional marine forecasts and warnings (48 rows). ",
        },
        columns: JMA_COLUMNS.kana, defaultTable: "jp_jma_marine_regions",
    }),
    jma({
        id: "eew_regions", file: "20190125_AreaForecastEEW_GIS.zip", bytes: 94_549_424, name: "緊急地震速報／地方予報区",
        title: { ja_JP: "気象庁 緊急地震速報／地方予報区", en_US: "JMA Earthquake Early Warning regional areas" },
        hint: {
            ja_JP: "緊急地震速報で使う地方の区域（「北海道」「東北」など。14 行）です。",
            en_US: "Regional areas used in Earthquake Early Warnings (14 rows). ",
        },
        columns: JMA_COLUMNS.kana, defaultTable: "jp_jma_eew_regions",
    }),
    jma({
        id: "eew_prefectures", file: "20190125_AreaForecastLocalEEW_GIS.zip", bytes: 98_310_013, name: "緊急地震速報／府県予報区",
        title: { ja_JP: "気象庁 緊急地震速報／府県予報区", en_US: "JMA Earthquake Early Warning prefectural areas" },
        hint: {
            ja_JP: "緊急地震速報で使う府県の区域（「北海道道央」など。56 行）です。",
            en_US: "Prefectural areas used in Earthquake Early Warnings (56 rows). ",
        },
        columns: JMA_COLUMNS.kana, defaultTable: "jp_jma_eew_prefectures",
    }),
    jma({
        id: "earthquake_prefectures", file: "20190125_AreaInformationPrefectureEarthquake_GIS.zip", bytes: 97_394_968, name: "地震情報／都道府県等",
        title: { ja_JP: "気象庁 地震情報／都道府県等", en_US: "JMA earthquake information: prefectures" },
        hint: {
            ja_JP: "地震情報で使う都道府県の区域（47 行。code は都道府県コード）です。",
            en_US: "Prefectures as used in earthquake information (47 rows; code is the prefecture code). ",
        },
        columns: JMA_COLUMNS.code, defaultTable: "jp_jma_earthquake_prefectures",
    }),
    jma({
        id: "earthquake_subdivisions", file: "20240520_AreaForecastLocalE_GIS.zip", bytes: 110_642_970, name: "地震情報／細分区域",
        title: { ja_JP: "気象庁 地震情報／細分区域", en_US: "JMA earthquake information: subdivision areas" },
        hint: {
            ja_JP: "震度の発表で使う区域（「石狩地方北部」など。194 行）です。",
            en_US: "The areas used when announcing seismic intensity (194 rows). ",
        },
        columns: JMA_COLUMNS.kana, defaultTable: "jp_jma_earthquake_subdivisions",
    }),
    jma({
        id: "tsunami_regions", file: "20240520_AreaTsunami_GIS.zip", bytes: 93_554_392, name: "津波予報区",
        title: { ja_JP: "気象庁 津波予報区", en_US: "JMA tsunami forecast regions" },
        hint: {
            ja_JP: "津波警報・注意報を発表する単位の区域（70 行）です。面ではなく海岸線（線）です。",
            en_US: "The regions for which tsunami warnings and advisories are issued (70 rows). These are coastlines (lines), not polygons. ",
        },
        columns: JMA_COLUMNS.kana, defaultTable: "jp_jma_tsunami_regions",
    }),
]
