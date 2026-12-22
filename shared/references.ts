// Reference data kinds for Japan (keys of import.reference in app.yaml). Importing is done by open data scenarios (provides in scenarios.ts).
// Column names are those of the imported table (a table that app.yaml points to must have the same columns). Old keys of the pack (e.g. municipality) are aliases.
import type { ReferenceKindDef } from "kazamap-plugin-api"

/** Common ABR columns (keys of town block, city block, residence and lot number, abolition date, and representative point). */
const ABR_KEYS = { lg_code: "lg_code", machiaza_id: "machiaza_id", ablt_date: "ablt_date", geometry: "geom" }

export const JP_REFERENCES: ReferenceKindDef[] = [
    {
        // National Land Numerical Information Administrative Area (N03). Designated cities are held per ward (the city code merges wards at join time; the core's code_join rule).
        id: "jp.municipality",
        aliases: ["municipality"],
        label: { ja_JP: "行政区域", en_US: "Municipal boundaries" },
        use: "boundary",
        columns: { code: "municipality_code", geometry: "geom", prefecture_name: "prefecture_name", municipality_name: "municipality_name", ward_name: "ward_name" },
    },
    {
        // Japan Post KEN_ALL (postal code -> municipality code).
        id: "jp.postal",
        aliases: ["postal"],
        label: { ja_JP: "郵便番号", en_US: "Postal codes" },
        use: "code_map",
        columns: { code: "postal_code", target_code: "municipality_code" },
    },
    {
        // e-Stat Population Census small-area (town block, oaza) boundaries. One row per detached part (the same key_code on several rows; merged with ST_Union at join time).
        // No municipality-name role is written (so the rule that merges prefecture and designated-city codes, applied to N03-shaped boundaries, is not used).
        id: "jp.census2020_small_area",
        label: { ja_JP: "国勢調査 2020 年の小地域（町丁・字等）", en_US: "2020 Census small areas (towns / chome)" },
        use: "boundary",
        columns: { code: "key_code", geometry: "geom" },
    },
    {
        // ABR town blocks. Prefecture rows (empty city) and municipality rows (empty machiaza_id) are also included (to fall back to a coarse precision).
        id: "jp.abr_town",
        aliases: ["abr_town"],
        label: { ja_JP: "町字", en_US: "Towns (choaza)" },
        use: "geocode",
        columns: {
            ...ABR_KEYS, pref: "pref", county: "county", city: "city", ward: "ward", oaza_cho: "oaza_cho", chome: "chome", koaza: "koaza",
            rsdt_addr_flg: "rsdt_addr_flg",
        },
    },
    {
        id: "jp.abr_block",
        aliases: ["abr_block"],
        label: { ja_JP: "住居表示の街区", en_US: "Residence-indication blocks" },
        use: "geocode",
        columns: { ...ABR_KEYS, blk_num: "blk_num" },
    },
    {
        id: "jp.abr_residence",
        aliases: ["abr_residence"],
        label: { ja_JP: "住居表示の住居", en_US: "Residence-indication residences" },
        use: "geocode",
        columns: { ...ABR_KEYS, blk_num: "blk_num", rsdt_num: "rsdt_num", rsdt_num2: "rsdt_num2" },
    },
    {
        id: "jp.abr_parcel",
        aliases: ["abr_parcel"],
        label: { ja_JP: "地番", en_US: "Parcels" },
        use: "geocode",
        columns: { ...ABR_KEYS, prc_num1: "prc_num1", prc_num2: "prc_num2", prc_num3: "prc_num3" },
    },
]
