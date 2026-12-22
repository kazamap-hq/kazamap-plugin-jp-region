// Normalizers for Japanese values (NormalizerDef).
// They run as DuckDB SQL macros (the same SQL in the server's read.ts and the web UI preview). The JS version is used for web UI guessing, sample display and golden tests.
// - jp.estat_value: empties the symbols ("-", "X", "*") that e-Stat (statistical GIS) statistics tables use instead of numbers. Not chosen by guessing
//   (there is no column of only symbols; it cannot be told from an ordinary numeric column). Written on the columns of e-Stat scenarios.
// The wareki normalizer (date_ja) is in the ja_jp language pack (ja_jp/shared/normalize.ts).
import type { NormalizerDef } from "kazamap-plugin-api"

/** DuckDB string literal (as in standard SQL, backslash is not special). */
const lit = (s: string) => `'${s.replaceAll("'", "''")}'`

// ------------------------------------------------------------------ Symbols in e-Stat statistics tables

/**
 * Symbols used instead of numbers in e-Stat (statistical GIS) statistics tables (they land in numeric columns, so a type cast would fail as they are).
 * "-": no applicable value (zero for population or household counts). "X": suppressed (areas where HTKSYORI is 2; the value is added to the area in HTKSAKI).
 * "*": suppressed total of grid square statistics. "-" and "X" were confirmed in the 6 small-area tables of the 2020 Population Census (Tottori); "*" follows the distributor's description.
 */
export const ESTAT_SYMBOLS = ["-", "X", "*"]

/** null for a symbol; otherwise the value as is with surrounding whitespace removed (null if empty). */
export const NormalizeEstatValue = (s: string): string | null => {
    const t = s.trim()
    return t === "" || ESTAT_SYMBOLS.includes(t) ? null : t
}

export const ESTAT_VALUE: NormalizerDef = {
    id: "jp.estat_value",
    label: { ja_JP: "e-Stat の記号（- X *）を空に", en_US: "e-Stat symbols (- X *) to null" },
    hint: {
        ja_JP: "e-Stat の統計の表で、該当数値なしの「-」・秘匿の「X」「*」を空にします（型は数値に）",
        en_US: "Turns the symbols in e-Stat statistical tables (\"-\" not applicable, \"X\" / \"*\" suppressed) into null (numeric types)",
    },
    types: ["integer", "bigint", "double precision", "numeric"],
    guessType: "bigint",
    // Not chosen by guessing (it cannot be told from an ordinary numeric column).
    looksLike: () => false,
    apply: NormalizeEstatValue,
    macros: [
        `CREATE OR REPLACE TEMP MACRO kz_jp_estat_value(s) AS CASE WHEN trim(s) IN (${ESTAT_SYMBOLS.map(lit).join(", ")}) THEN NULL ELSE nullif(trim(s), '') END`,
    ],
    sql: "kz_jp_estat_value({value})",
    ai: "\"jp.estat_value\" for numeric columns of Japanese e-Stat statistical tables: the symbols \"-\", \"X\" and \"*\" become null (numeric types only)",
}

export const JP_NORMALIZERS: NormalizerDef[] = [ESTAT_VALUE]
