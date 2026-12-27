// Scenarios mapping National Land Numerical Information (Kokudo Suchi Joho) code column names to names (column presets of the jp pack).
// Attribute names of National Land Numerical Information (e.g. N03_001) are unreadable, so columns get English snake_case names (the Japanese names are only shown alongside on screen).
// Definitions follow the "attribute information" of each dataset on the National Land Numerical Information download site. Older editions may differ in attribute meaning, so label notes it.
// Value codes (school type, railway category, ...) have a code table (codes), and the Plan's lookups add a name column (the code column stays).
// Code tables are copies of the site's code lists (/ksj/gml/codelist/...).
// How presets are applied (detecting from column names, building lookups) is in the core shared/ingest/column_presets.ts. Must not depend on Node APIs.
// Column presets are the part of the open data manifest (columnPreset). The manifest (attribution, license) is in scenarios.ts; this file only has column definitions.

import type { ColumnPresetPart } from "kazamap-plugin-api"

/** Code lists (named after the code list page names of National Land Numerical Information). */
const RailwayClassCd: Record<string, string> = {
    "11": "普通鉄道JR", "12": "普通鉄道", "13": "鋼索鉄道", "14": "懸垂式鉄道", "15": "跨座式鉄道", "16": "案内軌条式鉄道", "17": "無軌条鉄道",
    "21": "軌道", "22": "懸垂式モノレール", "23": "跨座式モノレール", "24": "案内軌条式", "25": "浮上式",
}
const InstitutionTypeCd: Record<string, string> = { "1": "JRの新幹線", "2": "JR在来線", "3": "公営鉄道", "4": "民営鉄道", "5": "第三セクター" }
const SchoolClassCd: Record<string, string> = {
    "16001": "小学校", "16002": "中学校", "16003": "中等教育学校", "16004": "高等学校", "16005": "高等専門学校", "16006": "短期大学", "16007": "大学",
    "16011": "幼稚園", "16012": "特別支援学校", "16013": "幼保連携型認定こども園", "16014": "義務教育学校", "16015": "各種学校", "16016": "専修学校",
}
const AdminCd: Record<string, string> = { "1": "国", "2": "都道府県", "3": "市区町村", "4": "民間", "0": "その他" }
const ClosedSchoolCode: Record<string, string> = { "0": "調査なし", "1": "開校中", "2": "休校中" }
const BusClassCd: Record<string, string> = { "1": "路線バス（民間）", "2": "路線バス（公営）", "3": "コミュニティバス", "4": "デマンドバス", "5": "その他" }
const MedClassCd: Record<string, string> = { "1": "病院", "2": "診療所", "3": "歯科診療所" }
const EstClassCd: Record<string, string> = { "1": "国", "2": "公的医療機関", "3": "社会保険関係団体", "4": "医療法人", "5": "個人", "6": "その他", "9": "分類対象外" }
const EmergencyHospitalCd: Record<string, string> = { "1": "指定あり", "9": "指定なし" }
const DisasterHospitalCd: Record<string, string> = { "1": "基幹", "2": "地域", "9": "指定なし" }
const PubOfficeCd: Record<string, string> = {
    "1": "本庁（市役所、区役所、町役場、村役場）", "2": "支所、出張所、連絡所", "3": "上記以外の行政サービス施設", "4": "公立公民館", "5": "集会施設",
}
const CodeOfPhenomenon: Record<string, string> = { "1": "急傾斜地の崩壊", "2": "土石流", "3": "地滑り" }
const CodeOfZone_A33: Record<string, string> = {
    "1": "土砂災害警戒区域（指定済）", "2": "土砂災害特別警戒区域（指定済）", "3": "土砂災害警戒区域（指定前）", "4": "土砂災害特別警戒区域（指定前）",
}
const CodeOfUnSpecification: Record<string, string> = { "0": "特別警戒区域指定済み", "1": "特別警戒区域未指定" }
/** The A09 of the 2018 edition uses this table (the 2019 edition; numbering differs from the old UrbanPlanningAreaCd, where 1 meant urban area; checked against real values for Tokyo and Tottori). */
const UrbanPlanningAreaCd_2019: Record<string, string> = { "1": "市街化区域", "2": "市街化調整区域", "3": "その他用途地域", "4": "用途未設定" }
const RegularFlightCd: Record<string, string> = { "1": "ジェット定期便あり", "2": "プロペラ定期便あり", "3": "定期便なし" }
// Flood inundation assumed areas (A31a, A31b; water_depth_code.xlsx, flood_duration_code.html, hazardous_area_classification_code.html).
const WaterDepthCd: Record<string, string> = {
    "1": "0～0.5m未満", "2": "0.5～3.0m未満", "3": "3.0～5.0m未満", "4": "5.0～10.0m未満", "5": "10.0～20.0m未満", "6": "20.0m以上",
}
const FloodDurationCd: Record<string, string> = {
    "1": "12時間未満", "2": "12時間以上24時間未満（1日間）", "3": "24時間以上72時間未満（3日間）", "4": "72時間以上168時間未満（1週間）",
    "5": "168時間以上336時間未満（2週間）", "6": "336時間以上672時間未満（4週間）", "7": "672時間以上（4週間以上）",
}
const HazardousAreaClassificationCd: Record<string, string> = { "1": "氾濫流", "2": "河岸浸食", "3": "どちらも該当" }
// Detailed land use grid squares (LandUseCd-09.html: fiscal years 2009, 2014, 2016, 2021). Missing numbers marked "-" are not listed.
const LandUseCd_09: Record<string, string> = {
    "0100": "田", "0200": "その他の農用地", "0500": "森林", "0600": "荒地", "0700": "建物用地", "0901": "道路", "0902": "鉄道", "1000": "その他の用地",
    "1100": "河川地及び湖沼", "1400": "海浜", "1500": "海水域", "1600": "ゴルフ場",
}
// Roads (N13).
const N13_RoadType: Record<string, string> = { "1": "通常部", "2": "庭園路", "3": "徒歩道", "4": "石段", "5": "不明" }
const N13_RoadCategory: Record<string, string> = { "1": "国道", "2": "都道府県道", "3": "市区町村道等", "4": "高速自動車国道等", "5": "その他", "6": "不明" }
const N13_RoadState: Record<string, string> = { "1": "通常部", "2": "橋・高架", "3": "トンネル", "4": "雪囲い", "5": "建設中", "6": "その他", "7": "不明" }
const N13_RoadWidth: Record<string, string> = { "1": "3m未満", "2": "3m-5.5m未満", "3": "5.5m-13m未満", "4": "13m-19.5m未満", "5": "19.5m以上", "6": "不明" }
const N13_ToilRoadSection: Record<string, string> = { "1": "無料", "2": "有料" }

/** Last column (rank or category) of each flood inundation category (the number in the attribute name: 1 planned scale, 2 maximum assumed scale, 3 inundation duration, 4 house collapse flood areas). */
const A31_RANKS = {
    "1": { name: "depth_rank", label: "浸水深ランク", codes: WaterDepthCd },
    "2": { name: "depth_rank", label: "浸水深ランク", codes: WaterDepthCd },
    "3": { name: "duration_rank", label: "浸水継続時間ランク", codes: FloodDurationCd },
    "4": { name: "hazard_type", label: "危険区域区分", codes: HazardousAreaClassificationCd },
}
/** A31a (per river): attribute names are A31a_<category>01 to 05 (for house collapse flood areas, both flood flow and riverbank erosion use A31a_401 onwards). */
const a31a = (n: keyof typeof A31_RANKS) => ({
    columns: [
        { source: `A31a_${n}01`, name: "river_code", label: "河川番号（番号の無い河川は仮河川コード）", code: true },
        { source: `A31a_${n}02`, name: "river_name", label: "河川名" },
        { source: `A31a_${n}03`, name: "administrator_code", label: "河川管理者コード（作成種別コード）", code: true },
        { source: `A31a_${n}04`, name: "administrator_name", label: "河川管理者" },
        { source: `A31a_${n}05`, ...A31_RANKS[n] },
    ],
})
/** A31b (primary grid square): only one attribute, rank or category (A31b_<category>01). With one column, it is used only for the Plan's columns in scenarios.ts (not as a column preset). */
const a31b = (n: keyof typeof A31_RANKS) => ({ columns: [{ source: `A31b_${n}01`, ...A31_RANKS[n] }] })

/** Data ID (e.g. N03) -> column definitions. */
export const KSJ_COLUMNS = {
    n03: {
        columns: [
            { source: "N03_001", name: "prefecture_name", label: "都道府県名" },
            { source: "N03_002", name: "subprefecture_name", label: "北海道の振興局名（古いバージョンは支庁・振興局名）" },
            { source: "N03_003", name: "county_name", label: "郡名（古いバージョンは郡・政令都市名）" },
            { source: "N03_004", name: "municipality_name", label: "市区町村名" },
            { source: "N03_005", name: "ward_name", label: "政令指定都市の行政区名" },
            { source: "N03_007", name: "municipality_code", label: "全国地方公共団体コード", code: true },
        ],
    },
    n02: {
        columns: [
            { source: "N02_001", name: "railway_type", label: "鉄道区分", codes: RailwayClassCd },
            { source: "N02_002", name: "operator_type", label: "事業者種別", codes: InstitutionTypeCd },
            { source: "N02_003", name: "line_name", label: "路線名" },
            { source: "N02_004", name: "operator_name", label: "運営会社" },
            { source: "N02_005", name: "station_name", label: "駅名" },
            { source: "N02_005c", name: "station_code", label: "駅コード", code: true },
            { source: "N02_005g", name: "station_group_code", label: "グループコード", code: true },
        ],
    },
    p11: {
        columns: [
            { source: "P11_001", name: "stop_name", label: "バス停名" },
            { source: "P11_002", name: "operator_name", label: "バス事業者名" },
            { source: "P11_005", name: "note", label: "備考" },
        ],
        patterns: [
            { re: "P11_003_(\\d+)", name: "route_$1", label: "バス系統 $1" },
            { re: "P11_004_(\\d+)", name: "route_type_$1", label: "バス区分コード $1", codes: BusClassCd },
        ],
    },
    p29: {
        columns: [
            { source: "P29_001", name: "municipality_code", label: "行政区域コード", code: true },
            { source: "P29_002", name: "school_code", label: "学校コード", code: true },
            { source: "P29_003", name: "school_type", label: "学校分類", codes: SchoolClassCd },
            { source: "P29_004", name: "school_name", label: "名称" },
            { source: "P29_005", name: "address", label: "所在地" },
            { source: "P29_006", name: "administrator_code", label: "管理者コード", codes: AdminCd },
            { source: "P29_007", name: "closure_type", label: "休校区分", codes: ClosedSchoolCode },
            { source: "P29_008", name: "campus_code", label: "キャンパスコード", code: true },
            { source: "P29_009", name: "school_name_note", label: "学校名備考" },
        ],
    },
    p04: {
        columns: [
            { source: "P04_001", name: "facility_type", label: "医療機関分類", codes: MedClassCd },
            { source: "P04_002", name: "facility_name", label: "施設名称" },
            { source: "P04_003", name: "address", label: "所在地" },
            { source: "P04_004", name: "departments_1", label: "診療科目1" },
            { source: "P04_005", name: "departments_2", label: "診療科目2（診療科目1が全角127文字を超えるとき）" },
            { source: "P04_006", name: "departments_3", label: "診療科目3（診療科目2が全角127文字を超えるとき）" },
            { source: "P04_007", name: "founder_type", label: "開設者分類（病院のみ）", codes: EstClassCd },
            { source: "P04_008", name: "beds", label: "病床数" },
            { source: "P04_009", name: "emergency_hospital", label: "救急告示病院", codes: EmergencyHospitalCd },
            { source: "P04_010", name: "disaster_base_hospital", label: "災害拠点病院", codes: DisasterHospitalCd },
        ],
    },
    p05: {
        columns: [
            { source: "P05_001", name: "municipality_code", label: "行政区域コード", code: true },
            { source: "P05_002", name: "facility_type", label: "施設分類", codes: PubOfficeCd },
            { source: "P05_003", name: "facility_name", label: "名称" },
            { source: "P05_004", name: "address", label: "所在地" },
        ],
    },
    a16: {
        columns: [
            { source: "A16_001", name: "did_id", label: "DIDid（地域コード 5 桁＋人口集中地区符号 2 桁）", code: true },
            { source: "A16_002", name: "municipality_code", label: "行政区域コード", code: true },
            { source: "A16_003", name: "municipality_name", label: "市区町村名称" },
            { source: "A16_004", name: "did_number", label: "人口集中地区符号（同じ市区町村の中で人口の多い順）" },
            { source: "A16_005", name: "population", label: "人口" },
            { source: "A16_006", name: "area_km2", label: "面積", unit: "km2" },
            { source: "A16_007", name: "previous_population", label: "前回人口" },
            { source: "A16_008", name: "previous_area_km2", label: "前回面積", unit: "km2" },
            { source: "A16_009", name: "population_ratio", label: "全域に占める人口集中地区の人口割合", unit: "%" },
            { source: "A16_010", name: "area_ratio", label: "全域に占める人口集中地区の面積割合", unit: "%" },
            { source: "A16_011", name: "census_year", label: "国勢調査年度" },
            { source: "A16_012", name: "population_male", label: "男の人口" },
            { source: "A16_013", name: "population_female", label: "女の人口" },
            { source: "A16_014", name: "households", label: "世帯数（総数）" },
        ],
    },
    a33: {
        columns: [
            { source: "A33_001", name: "phenomenon", label: "現象の種類", codes: CodeOfPhenomenon },
            { source: "A33_002", name: "zone_type", label: "区域区分", codes: CodeOfZone_A33 },
            { source: "A33_003", name: "prefecture_code", label: "都道府県コード", code: true },
            { source: "A33_004", name: "zone_number", label: "区域番号" },
            { source: "A33_005", name: "zone_name", label: "区域名" },
            { source: "A33_006", name: "location", label: "所在地" },
            { source: "A33_007", name: "notified_on", label: "告示日" },
            { source: "A33_008", name: "special_zone_unspecified", label: "特別警戒未指定フラグ", codes: CodeOfUnSpecification },
        ],
    },
    // Urban areas (2018 edition). Attributes have lowercase names and the DBF holds numbers (leading 0 of codes is lost: for Hokkaido prefec_cd is 1 and area_cd is 1101).
    a09: {
        columns: [
            { source: "prefec_cd", name: "prefecture_code", label: "都道府県コード", code: true },
            { source: "area_cd", name: "municipality_code", label: "行政区域コード（数値。頭の 0 は落ちている）", code: true },
            { source: "layer_no", name: "area_class", label: "都市地域区分", codes: UrbanPlanningAreaCd_2019 },
        ],
    },
    w09: {
        columns: [
            { source: "W09_001", name: "lake_name", label: "湖沼名" },
            { source: "W09_002", name: "municipality_code", label: "行政区域コード", code: true },
            { source: "W09_003", name: "max_depth_m", label: "最大水深（「日本の湖沼アトラス」の自然湖沼のみ）", unit: "m" },
            { source: "W09_004", name: "surface_elevation_m", label: "水面標高（「日本の湖沼アトラス」の自然湖沼のみ）", unit: "m" },
        ],
    },
    c28: {
        columns: [
            { source: "C28_000", name: "airport_id", label: "空港ID", code: true },
            { source: "C28_001", name: "municipality_code", label: "行政区域コード", code: true },
            { source: "C28_003", name: "airport_type", label: "種別（空港種別コード）", code: true },
            // C28_004 and C28_008 are enumerations, and the shp holds names (e.g. "in service") (checked against real data).
            { source: "C28_004", name: "status", label: "供用中・建設中の区別（供用中・建設中・休止中）" },
            { source: "C28_005", name: "airport_name", label: "名称" },
            { source: "C28_006", name: "founder_code", label: "設置者（設置者・管理者コード）", code: true },
            { source: "C28_007", name: "administrator_code", label: "管理者（設置者・管理者コード）", code: true },
            { source: "C28_008", name: "specified_airfield", label: "特定飛行場の指定状況" },
            { source: "C28_009", name: "hours_start", label: "運用開始時刻（hhmm）" },
            { source: "C28_010", name: "hours_end", label: "運用終了時刻（hhmm）" },
            { source: "C28_011", name: "regular_flights", label: "定期便の有無", codes: RegularFlightCd },
            { source: "C28_012", name: "runway_lengths_m", label: "滑走路延長（複数はカンマ区切り）", unit: "m" },
            { source: "C28_013", name: "runway_widths_m", label: "滑走路幅（複数はカンマ区切り）", unit: "m" },
        ],
    },
    a31a_1: a31a("1"),
    a31a_2: a31a("2"),
    a31a_3: a31a("3"),
    a31a_4: a31a("4"),
    a31b_1: a31b("1"),
    a31b_2: a31b("2"),
    a31b_3: a31b("3"),
    a31b_4: a31b("4"),
    // Detailed land use grid square (100 m). The grid square code is the 8-digit 3rd-order code plus 2 digits of 1/10 subdivision.
    l03b: {
        columns: [
            { source: "L03b_001", name: "mesh_code", label: "メッシュコード（3 次メッシュの 1/10 細分。10 桁）", code: true },
            { source: "L03b_002", name: "land_use", label: "土地利用種別", codes: LandUseCd_09 },
            { source: "L03b_003", name: "photo_date", label: "衛星写真撮影年月日（YYYYMMDD）" },
        ],
    },
    n13: {
        columns: [
            { source: "N13_001", name: "registered_on", label: "データ登録日（電子国土基本図に地物が生成された日。供用開始日ではない）" },
            { source: "N13_002", name: "road_type", label: "種別", codes: N13_RoadType },
            { source: "N13_003", name: "road_class", label: "道路分類", codes: N13_RoadCategory },
            { source: "N13_004", name: "road_state", label: "道路状態", codes: N13_RoadState },
            { source: "N13_005", name: "level", label: "階層順（地上からの立体的な位置関係）" },
            { source: "N13_006", name: "width_class", label: "幅員区分", codes: N13_RoadWidth },
            { source: "N13_007", name: "toll", label: "有料区分", codes: N13_ToilRoadSection },
            { source: "N13_008", name: "mesh2_code", label: "二次メッシュ番号", code: true },
        ],
    },
} satisfies Record<string, ColumnPresetPart>
