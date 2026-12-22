// Region master. The data file data/masters/jp_area.jsonl is built by tools/masters/build.mts (from statistics LOD, the Ministry of Internal Affairs and Communications list, and N03).
// The core (api) copies it to region_masters in the system schema, and range lists and others read it. This file only has the definition (the data is not imported).
import type { MasterDef } from "kazamap-plugin-api"
import { JP_AREA_AS_OF } from "./prefectures.gen"

/**
 * Prefectures, municipalities (including special wards and designated cities themselves) and wards of designated cities. code is 2 digits for prefectures and 5 digits for others (no check digit).
 * extra: lg_code (6 digits with check digit), kana, kind (municipality category: designated_city, core_city, special_city, special_ward, city, town, village),
 * district (county name), subprefecture (Hokkaido subprefecture name). The version follows the statistics LOD version. Geometry exists only in the version valid at the time of N03.
 */
export const JP_AREA_MASTER: MasterDef = {
    id: "jp.area",
    label: { ja_JP: "都道府県・市区町村", en_US: "Prefectures and municipalities" },
    levels: [
        { id: "pref", label: { ja_JP: "都道府県", en_US: "Prefecture" } },
        { id: "municipality", label: { ja_JP: "市区町村", en_US: "Municipality" } },
        { id: "ward", label: { ja_JP: "政令指定都市の区", en_US: "Ward of a designated city" } },
    ],
    file: "data/masters/jp_area.jsonl",
    source: {
        name: { ja_JP: "統計LOD（標準地域コード）・国土数値情報（行政区域）", en_US: "Statistical LOD (Standard Area Codes) and National Land Numerical Information (Administrative Areas)" },
        license: "CC BY 4.0",
        attribution: "「統計LOD」（総務省統計局）、「国土数値情報（行政区域データ）」（国土交通省）を加工して作成",
        asOf: JP_AREA_AS_OF,
    },
    // Names for range lists (e.g. "Shizuoka Prefecture Hamamatsu City Naka Ward" in Japanese, or "Naka-ku, Hamamatsu-shi, Shizuoka-ken"; counties and subprefectures are not included).
    nameJoin: { ja_JP: { separator: "", order: "top_down" }, en_US: { separator: ", ", order: "bottom_up" } },
    // The date of an abolition or merger is a Japanese date.
    timeZone: "Asia/Tokyo",
    // The list of children is in code order (national local government code = the conventional order).
    childOrder: "code",
}
