// Code -> join key for municipality codes, postal codes and Population Census (Kokusei Chosa) small-area codes (code_join).
// The join runs inside PG (the reference data is an imported table), so the expression that normalizes a value into a key is PG SQL
// (an expression only; no plpgsql function is created). The same rules also exist in JS for web UI samples, guessing and golden tests.
//
// Municipality code (national local government code, JIS X 0402): 2-digit prefecture + 3-digit municipality + 1 check digit. The key is the 5 digits without the check digit (same as N03_007).
// - 6 digits: verify the check digit and take the first 5 (no key if it does not match)
// - 5 digits: as is. But if the municipality part starts with 0 and is not 000 (no such 5-digit code exists), it is a 6-digit code that lost its leading 0
// - 4 digits: a 5-digit code that lost its leading 0 (prefectures 01 to 07, and 08, 09)
// - 1 to 2 digits: a prefecture (PP000; in a join, the whole prefecture)
// - No key unless the prefecture part is 01 to 47
// Postal code: 7 digits (hyphens, the postal mark, whitespace and full-width digits are allowed). 6 digits means a lost leading 0 (Hokkaido 0xx, in a column read as numbers).
// Census small-area code (e-Stat KEY_CODE): 5-digit municipality + 4-digit town block / oaza (9 digits), or plus a 2-digit sub-block (11 digits).
// Statistics tables also have municipality total rows (5 digits), so 5 digits is a key too. Boundaries have only 9 digits (towns without sub-blocks) and 11 digits;
// a key with no matching row (municipality total, 9-digit sub-block total) becomes a boundary that merges the rows starting with that key (reference.prefix).
// Codes change by census, so the census year is in the key and in the reference data kind ID (jp.census2020_small_area).
// - 5, 9, 11 digits: as is. 4, 8, 10 digits: a code that lost its leading 0 (prefectures 01 to 07, and 08, 09)
// - No key unless the prefecture part is 01 to 47 (there is no check digit)
//
// The value before keying is the original value as a string (a trailing ".0" from a DuckDB decimal type such as 13101.0 is dropped, same as LookupKeyExpr in lookup.ts).
//
// SECURITY (SQL expressions): MunicipalityCodeKeySql and PostalCodeKeySql only wrap the user's value column expression (what the core puts in {value})
// in a template and never embed the value in SQL. They do not depend on kazamap functions (no function is created in the user's schema). When changing: keep it that way.
import type { CodeKeyDef } from "kazamap-plugin-api"

const FULL_DIGITS = "０１２３４５６７８９"
const HALF_DIGITS = "0123456789"
/** Characters removed as separators (whitespace, hyphen variants, postal mark). Same as the contents of the PG regex character class. */
const SEPARATORS = String.raw`\s\-‐‑‒–—―－−ー〒`
const SEPARATOR_RE = new RegExp(`[${SEPARATORS}]`, "g")

/** Check digit (JIS X 0402: the last digit of 11 minus the remainder of the weighted sum, weights 6, 5, 4, 3, 2, divided by 11). */
export const MunicipalityCheckDigit = (code5: string): number => {
    const sum = [6, 5, 4, 3, 2].reduce((s, w, i) => s + Number(code5[i]) * w, 0)
    return (11 - sum % 11) % 10
}

const cleanJs = (value: string | number | null | undefined): string | null => {
    if (value === null || value === undefined) { return null }
    const s = String(value)
        .replace(/[０-９]/g, c => HALF_DIGITS[FULL_DIGITS.indexOf(c)])
        .trim()
        .replace(/\.0+$/, "")
        .replace(SEPARATOR_RE, "")
    return s === "" ? null : s
}

const PREFECTURE_PART_RE = /^(0[1-9]|[1-3][0-9]|4[0-7])/

/** Municipality code key (5 digits; PP000 for a prefecture alone). null if no key can be made. */
export const NormalizeMunicipalityCode = (value: string | number | null | undefined): string | null => {
    const s = cleanJs(value)
    if (!s || !/^[0-9]{1,6}$/.test(s)) { return null }
    let key: string | null = null
    const six = (d: string) => MunicipalityCheckDigit(d) === Number(d[5]) ? d.slice(0, 5) : null
    if (s.length === 6) { key = six(s) }
    else if (s.length === 5 && s[2] === "0" && s.slice(2) !== "000") { key = six("0" + s) }
    else if (s.length === 5) { key = s }
    else if (s.length === 4) { key = "0" + s }
    else if (s.length <= 2) { key = s.padStart(2, "0") + "000" }
    return key && PREFECTURE_PART_RE.test(key) ? key : null
}

/** Postal code key (7 digits). null if no key can be made. */
export const NormalizePostalCode = (value: string | number | null | undefined): string | null => {
    const s = cleanJs(value)
    if (!s) { return null }
    if (/^[0-9]{7}$/.test(s)) { return s }
    if (/^[0-9]{6}$/.test(s)) { return "0" + s }
    return null
}

/** Census small-area code (KEY_CODE) key (5, 9 or 11 digits). null if no key can be made. */
export const NormalizeSmallAreaCode = (value: string | number | null | undefined): string | null => {
    const s = cleanJs(value)
    if (!s) { return null }
    const k = /^(?:[0-9]{5}|[0-9]{9}|[0-9]{11})$/.test(s) ? s : /^(?:[0-9]{4}|[0-9]{8}|[0-9]{10})$/.test(s) ? "0" + s : null
    return k !== null && PREFECTURE_PART_RE.test(k) ? k : null
}

// ------------------------------------------------------------------ PG SQL (key expression templates)

/** Where the value expression goes in a template (SQL_VALUE of kazamap-plugin-api). */
const VALUE = "{value}"

/** Value string -> string without separators (PG). text is a text expression. */
const cleanSql = (text: string) =>
    `NULLIF(regexp_replace(regexp_replace(btrim(translate(${text}, '${FULL_DIGITS}', '${HALF_DIGITS}')), '\\.0+$', ''), '[${SEPARATORS}]', '', 'g'), '')`

const checkDigitSql = (d: string) =>
    `(11 - (substr(${d}, 1, 1)::int * 6 + substr(${d}, 2, 1)::int * 5 + substr(${d}, 3, 1)::int * 4 + substr(${d}, 4, 1)::int * 3 + substr(${d}, 5, 1)::int * 2) % 11) % 10 = substr(${d}, 6, 1)::int`

/**
 * Template of the municipality code key expression (PG; same rules as NormalizeMunicipalityCode). {value} is a text expression (for a column, "col"::text).
 * The value is computed once in a subquery.
 */
export const MunicipalityCodeKeySql = `(SELECT CASE WHEN k ~ '^(0[1-9]|[1-3][0-9]|4[0-7])' THEN k END FROM (SELECT CASE
    WHEN s !~ '^[0-9]{1,6}$' THEN NULL
    WHEN length(s) = 6 THEN CASE WHEN ${checkDigitSql("s")} THEN left(s, 5) END
    WHEN length(s) = 5 AND substr(s, 3, 1) = '0' AND substr(s, 3) <> '000' THEN CASE WHEN ${checkDigitSql("('0' || s)")} THEN left('0' || s, 5) END
    WHEN length(s) = 5 THEN s
    WHEN length(s) = 4 THEN '0' || s
    WHEN length(s) <= 2 THEN lpad(s, 2, '0') || '000'
END AS k FROM (SELECT ${cleanSql(VALUE)} AS s) AS kz_s) AS kz_k)`

/** Template of the postal code key expression (PG; same rules as NormalizePostalCode). */
export const PostalCodeKeySql =
    `(SELECT CASE WHEN s ~ '^[0-9]{7}$' THEN s WHEN s ~ '^[0-9]{6}$' THEN '0' || s END FROM (SELECT ${cleanSql(VALUE)} AS s) AS kz_s)`

/** Template of the census small-area code key expression (PG; same rules as NormalizeSmallAreaCode). */
export const SmallAreaCodeKeySql = `(SELECT CASE WHEN k ~ '^(0[1-9]|[1-3][0-9]|4[0-7])' THEN k END FROM (SELECT CASE
    WHEN s ~ '^([0-9]{5}|[0-9]{9}|[0-9]{11})$' THEN s
    WHEN s ~ '^([0-9]{4}|[0-9]{8}|[0-9]{10})$' THEN '0' || s
END AS k FROM (SELECT ${cleanSql(VALUE)} AS s) AS kz_s) AS kz_k)`

// ------------------------------------------------------------------ Column guessing (web UI)

const nameOf = (name: string) => name.normalize("NFKC").toLowerCase()

/** Municipality code column names (partial match, compared after NFKC and lowercasing). */
const MUNICIPALITY_NAME_HINTS = [
    "団体コード", "自治体コード", "市区町村コード", "市町村コード", "市区町村cd", "市町村cd", "地方公共団体",
    "municipality_code", "municipality_cd", "city_code", "city_cd", "citycode", "lg_code", "lgcode", "jis_code", "jiscode", "n03_007",
]
/** Postal code column names. */
const POSTAL_NAME_HINTS = ["郵便番号", "郵便", "〒", "postal", "postcode", "zipcode", "zip_code", "zip"]

const filledOf = (values: (string | null)[]) => values.filter((v): v is string => v !== null && v.trim() !== "")

/** Share of values that can be keyed at or above which the column is accepted. */
const KEY_RATIO_MIN = 0.9

/**
 * Whether this looks like a municipality code column. The column name matches and at least 90% of non-empty values can be keyed.
 * Even if the name does not match, a column whose non-empty values are all 6 digits and at least 90% have a valid check digit counts
 * (5-digit numbers alone cannot be told from numeric values such as population, so the name is required).
 */
export const LooksLikeMunicipalityCodeColumn = (name: string, values: (string | null)[]): boolean => {
    const filled = filledOf(values)
    if (filled.length === 0) { return false }
    const n = nameOf(name)
    const keys = filled.filter(v => NormalizeMunicipalityCode(v) !== null).length
    if (MUNICIPALITY_NAME_HINTS.some(h => n.includes(h)) && keys >= filled.length * KEY_RATIO_MIN) { return true }
    const six = filled.map(cleanJs).filter((s): s is string => s !== null && /^[0-9]{6}$/.test(s))
    return six.length === filled.length && keys >= filled.length * KEY_RATIO_MIN
}

/**
 * Whether this looks like a postal code column. The column name matches and at least 90% of non-empty values can be keyed.
 * Even if the name does not match, a column where at least 90% look like 123-4567 counts as postal codes.
 */
export const LooksLikePostalCodeColumn = (name: string, values: (string | null)[]): boolean => {
    const filled = filledOf(values)
    if (filled.length === 0) { return false }
    const n = nameOf(name)
    const keys = filled.filter(v => NormalizePostalCode(v) !== null).length
    if (POSTAL_NAME_HINTS.some(h => n.includes(h)) && keys >= filled.length * KEY_RATIO_MIN) { return true }
    const hyphenated = filled.filter(v => /^\s*(?:〒\s*)?[0-9０-９]{3}[-－−ー‐][0-9０-９]{4}\s*$/.test(v)).length
    return hyphenated >= filled.length * KEY_RATIO_MIN
}

/** Small-area code column names (boundary and statistics tables of e-Stat use KEY_CODE). */
const SMALL_AREA_NAME_HINTS = ["key_code", "keycode", "小地域", "町丁"]

/**
 * Whether this looks like a census small-area code column. The column name matches, at least 90% of non-empty values can be keyed, and there is a 9- or 11-digit value (8 or 10 digits that lost a leading 0 also count).
 * A column with only 5 digits is a municipality code. A column with only 8 or only 10 digits may be a grid square code, so it is not matched. The column name is required because 9- or 11-digit numbers alone cannot be told from IDs.
 * e-Stat grid square statistics also use the name KEY_CODE; the grid guess (mesh.ts) looks first: grid square codes have uniform length, and in Honshu to Kyushu
 * the first 2 digits are 48 or more (no overlap with prefecture codes 01 to 47). Grid squares starting with 47 or less (south of 32 degrees north) overlap only when the end of a town number or a sub-block number
 * equals a grid subdivision number (1 to 4), which hardly happens with small-area numbers (0010, 0020, ... and sub-blocks from 01).
 */
export const LooksLikeSmallAreaCodeColumn = (name: string, values: (string | null)[]): boolean => {
    const filled = filledOf(values)
    if (filled.length === 0) { return false }
    const n = nameOf(name)
    if (!SMALL_AREA_NAME_HINTS.some(h => n.includes(h))) { return false }
    const keys = filled.map(NormalizeSmallAreaCode).filter((k): k is string => k !== null)
    if (keys.length < filled.length * KEY_RATIO_MIN || !keys.some(k => k.length > 5)) { return false }
    // Columns of uniform 8 or 10 digits cannot be told from 3rd-order grid square / quarter grid square codes (not treated as small-area codes that lost a leading 0).
    const lengths = new Set(filled.map(v => cleanJs(v)?.length))
    return !(lengths.size === 1 && [8, 10].some(n => lengths.has(n)))
}

/**
 * Without Administrative Area (N03) imported, join with the simplified geometry of the region master jp.area. The 6-digit ABR code (with check digit) becomes
 * the municipality code key (5 digits); postal codes join with the municipality code of KEN_ALL, so the key is the municipality code.
 * Prefectures (PP000) and designated cities have their own geometry in the master (N03's rule of merging wards is not needed).
 */
const AREA_MASTER = { master: "jp.area", levels: ["pref", "municipality", "ward"], value: "extra.lg_code", codeKey: "jp.municipality" }

/** Inferred in registration order (municipality code -> postal code -> small-area code). */
export const JP_CODE_KEYS: CodeKeyDef[] = [
    {
        id: "jp.municipality",
        aliases: ["municipality"],
        label: { ja_JP: "全国地方公共団体コード（自治体コード）", en_US: "local government code (JIS X 0402)" },
        normalize: NormalizeMunicipalityCode,
        keySql: MunicipalityCodeKeySql,
        looksLike: LooksLikeMunicipalityCodeColumn,
        reference: { boundary: "jp.municipality", master: AREA_MASTER },
        ai: "\"jp.municipality\" for Japanese municipality codes (全国地方公共団体コード)",
    },
    {
        id: "jp.postal",
        aliases: ["postal"],
        label: { ja_JP: "郵便番号", en_US: "postal code" },
        normalize: NormalizePostalCode,
        keySql: PostalCodeKeySql,
        looksLike: LooksLikePostalCodeColumn,
        reference: { boundary: "jp.municipality", via: "jp.postal", master: AREA_MASTER },
        ai: "\"jp.postal\" for Japanese postal codes",
    },
    {
        id: "jp.census2020_small_area",
        label: { ja_JP: "国勢調査 2020 年の小地域のコード（KEY_CODE）", en_US: "2020 Census small area code (KEY_CODE)" },
        normalize: NormalizeSmallAreaCode,
        keySql: SmallAreaCodeKeySql,
        looksLike: LooksLikeSmallAreaCodeColumn,
        reference: { boundary: "jp.census2020_small_area", prefix: true },
        ai: "\"jp.census2020_small_area\" for Japanese census small area codes (e-Stat KEY_CODE of towns / chome, 9 or 11 digits)",
    },
]
