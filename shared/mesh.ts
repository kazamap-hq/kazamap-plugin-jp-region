// Standard Grid Square code (Hyojun Chiiki Mesh, JIS X 0410) -> polygon.
// It needs no external data because it is computed. It runs as DuckDB SQL macros (the same SQL in the server's read.ts and the web UI preview).
// No function is added on the PG side. The JS version (MeshBounds) is used for guessing and golden tests.
//
// Supported levels: 1st (4 digits), 2nd (6), 3rd (8), 1/2 (9), 1/4 (10), 1/8 (11).
// Double and 5x grid squares (ending in 5 / 7 digits) are not supported (no geometry).
// The SRID is fixed to 4326 (the difference between JGD2011 and WGS84 is negligible on a map).
import type { GridDef } from "kazamap-plugin-api"

/** Shape validation (written so that RE2 and JS give the same meaning). */
const MESH_RE_SRC = "[0-9]{4}(?:[0-7]{2}(?:[0-9]{2}[1-4]{0,3})?)?"
const MESH_RE = new RegExp(`^${MESH_RE_SRC}$`)

/**
 * Unit of calculation: 1/8 second (so that the east-west width of a 1/8 grid square, 5.625 seconds, is an integer). Integers are added and divided into degrees only once at the end,
 * so boundaries carry no error such as 35.675000000000004 (the boundary values match the neighboring grid square).
 */
const UNITS_PER_DEGREE = 3600 * 8
/** North-south width (1/8 second) per level (digits). The east-west width is 1.5 times. */
const MESH_HEIGHTS: Record<number, number> = {
    4: 40 * 60 * 8,
    6: 5 * 60 * 8,
    8: 30 * 8,
    9: 15 * 8,
    10: 7.5 * 8,
    11: 3.75 * 8,
}

/** Value -> grid square code string (full-width digits, surrounding whitespace, and "-" or whitespace separators are allowed; same as kz_jp_mesh_code in SQL). */
export const NormalizeMeshCode = (v: string) =>
    v.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[-\s]/g, "")

/** Extent of a grid square (degrees of longitude and latitude). null if it is not a grid square code. */
export const MeshBounds = (value: string): { minX: number, minY: number, maxX: number, maxY: number, digits: number } | null => {
    const c = NormalizeMeshCode(value)
    if (!MESH_RE.test(c)) { return null }
    const d = (i: number) => Number(c[i - 1])
    let lat = Number(c.slice(0, 2)) * MESH_HEIGHTS[4]
    let lon = (Number(c.slice(2, 4)) + 100) * UNITS_PER_DEGREE
    if (c.length >= 6) { lat += d(5) * MESH_HEIGHTS[6]; lon += d(6) * MESH_HEIGHTS[6] * 1.5 }
    if (c.length >= 8) { lat += d(7) * MESH_HEIGHTS[8]; lon += d(8) * MESH_HEIGHTS[8] * 1.5 }
    for (const i of [9, 10, 11]) {
        if (c.length < i) { break }
        lat += Math.floor((d(i) - 1) / 2) * MESH_HEIGHTS[i]
        lon += ((d(i) - 1) % 2) * MESH_HEIGHTS[i] * 1.5
    }
    const h = MESH_HEIGHTS[c.length]
    const U = UNITS_PER_DEGREE
    return { minX: lon / U, minY: lat / U, maxX: (lon + h * 1.5) / U, maxY: (lat + h) / U, digits: c.length }
}

/** Whether it is a grid square in the range of Japan (for guessing: the first 2 digits of the primary grid square are 30 to 68, the last 2 digits are 22 to 53). */
const inJapan = (c: string) => {
    const a = Number(c.slice(0, 2))
    const b = Number(c.slice(2, 4))
    return a >= 30 && a <= 68 && b >= 22 && b <= 53
}

/** Whether the column name looks like a grid square (e-Stat grid square statistics use KEY_CODE). */
const MESH_NAME_RE = /mesh|メッシュ|key_?code/i

/** Guess: the share of non-empty values that must be grid square codes. */
const MESH_RATIO = 0.9

/**
 * Whether this looks like a grid square code column. Uniform digit count and at least 90% are grid square codes in the range of Japan.
 * 4- and 6-digit values are easily confused with years and numbers, so they are accepted only when the column name looks like a grid square.
 */
export const LooksLikeMeshColumn = (name: string, values: (string | null)[]): boolean => {
    const filled = values.filter((v): v is string => v !== null && v.trim() !== "").map(NormalizeMeshCode)
    if (filled.length === 0) { return false }
    const ok = filled.filter(c => MESH_RE.test(c) && inJapan(c))
    if (ok.length < filled.length * MESH_RATIO) { return false }
    const digits = new Set(ok.map(c => c.length))
    if (digits.size !== 1) { return false }
    return MESH_NAME_RE.test(name) || [...digits][0] >= 8
}

/** kz_jp_mesh_polygon(v): value (any type) -> polygon (NULL if it is not a grid square code). */
const MESH_MACROS_SQL: string[] = [
    // RE2 \s matches only ASCII whitespace. Also remove the full-width space to match JS \s.
    "CREATE OR REPLACE TEMP MACRO kz_jp_mesh_code(v) AS regexp_replace(translate(trim(CAST(v AS VARCHAR)), '０１２３４５６７８９', '0123456789'), '[-\\s　]', '', 'g')",
    "CREATE OR REPLACE TEMP MACRO kz_jp_mesh_d(c, i) AS CASE WHEN length(c) >= i THEN CAST(substr(c, i, 1) AS BIGINT) ELSE 0 END",
    // Number of the 1/2, 1/4 and 1/8 subdivision (1 to 4) -> north-south and east-west position (0 / 1). 0 if that digit is absent.
    "CREATE OR REPLACE TEMP MACRO kz_jp_mesh_sub_y(c, i) AS CASE WHEN length(c) >= i THEN (CAST(substr(c, i, 1) AS BIGINT) - 1) // 2 ELSE 0 END",
    "CREATE OR REPLACE TEMP MACRO kz_jp_mesh_sub_x(c, i) AS CASE WHEN length(c) >= i THEN (CAST(substr(c, i, 1) AS BIGINT) - 1) % 2 ELSE 0 END",
    // North-south width (1/8 second; east-west is 1.5 times).
    `CREATE OR REPLACE TEMP MACRO kz_jp_mesh_h(c) AS CASE length(c) ${Object.entries(MESH_HEIGHTS).map(([n, h]) => `WHEN ${n} THEN ${h}`).join(" ")} END`,
    // South-west corner (integer in 1/8 second).
    `CREATE OR REPLACE TEMP MACRO kz_jp_mesh_lat(c) AS CAST(substr(c, 1, 2) AS BIGINT) * ${MESH_HEIGHTS[4]}
        + kz_jp_mesh_d(c, 5) * ${MESH_HEIGHTS[6]} + kz_jp_mesh_d(c, 7) * ${MESH_HEIGHTS[8]}
        + kz_jp_mesh_sub_y(c, 9) * ${MESH_HEIGHTS[9]} + kz_jp_mesh_sub_y(c, 10) * ${MESH_HEIGHTS[10]} + kz_jp_mesh_sub_y(c, 11) * ${MESH_HEIGHTS[11]}`,
    `CREATE OR REPLACE TEMP MACRO kz_jp_mesh_lon(c) AS (CAST(substr(c, 3, 2) AS BIGINT) + 100) * ${UNITS_PER_DEGREE}
        + kz_jp_mesh_d(c, 6) * ${MESH_HEIGHTS[6] * 1.5} + kz_jp_mesh_d(c, 8) * ${MESH_HEIGHTS[8] * 1.5}
        + kz_jp_mesh_sub_x(c, 9) * ${MESH_HEIGHTS[9] * 1.5} + kz_jp_mesh_sub_x(c, 10) * ${MESH_HEIGHTS[10] * 1.5} + kz_jp_mesh_sub_x(c, 11) * ${MESH_HEIGHTS[11] * 1.5}`,
    `CREATE OR REPLACE TEMP MACRO kz_jp_mesh_envelope(c) AS CASE WHEN regexp_full_match(c, '${MESH_RE_SRC}') THEN ST_MakeEnvelope(
        kz_jp_mesh_lon(c) / ${UNITS_PER_DEGREE}.0, kz_jp_mesh_lat(c) / ${UNITS_PER_DEGREE}.0,
        (kz_jp_mesh_lon(c) + kz_jp_mesh_h(c) * 3 // 2) / ${UNITS_PER_DEGREE}.0, (kz_jp_mesh_lat(c) + kz_jp_mesh_h(c)) / ${UNITS_PER_DEGREE}.0) END`,
    "CREATE OR REPLACE TEMP MACRO kz_jp_mesh_polygon(v) AS kz_jp_mesh_envelope(kz_jp_mesh_code(v))",
]

export const JP_MESH: GridDef = {
    id: "jp.mesh",
    aliases: ["mesh"],
    label: { ja_JP: "標準地域メッシュコード", en_US: "standard grid square (mesh) code" },
    hint: {
        ja_JP: "標準地域メッシュコード（1 次〜3 次・1/2・1/4・1/8）からポリゴンを作ります。SRID は 4326 です。",
        en_US: "Builds polygons from Japanese standard grid square (mesh) codes (1st–3rd, 1/2, 1/4, 1/8). The SRID is 4326.",
    },
    srid: 4326,
    bounds: MeshBounds,
    looksLike: LooksLikeMeshColumn,
    macros: MESH_MACROS_SQL,
    sql: "kz_jp_mesh_polygon({value})",
    ai: "\"jp.mesh\" for Japanese standard grid square codes (標準地域メッシュ)",
}
