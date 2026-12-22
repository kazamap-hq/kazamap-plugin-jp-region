// Geocoder for the Address Base Registry (ABR) of the Digital Agency.
//
// Design:
// - The geocoder is self-made. ABR is imported as reference data (jp.abr.* in scenarios.ts; user schema, app.yaml import.reference) and matching runs
//   with the effective role's privileges (municipal addresses are never sent outside).
// - Town blocks (chocho, oaza) and residential addresses (jukyo hyoji: city block and building number) are the basis. Lot numbers (chiban; about 3 GB nationwide) are not used by default
//   and remain as an optional route (only for municipalities whose lot number reference data is imported;
//   "123-ban-chi 4" in an area without residential addresses is read as a lot number, and without that data matching stops at town block precision).
// - Address parsing happens in Node (this file); coordinates are joined with the reference data inside PG (the core's api/src/manager/ingest/geocode.ts
//   builds the SQL from the step declaration JP_ABR_GEOCODER.steps; the pack holds no SQL).
// - Match precision is kept in a column of the user's data (default geocode_level), with values such as jp.pref (older names such as pref are read as aliases).
//
// Parsing:
//   1. A form for comparison (AddressKey): NFKC, remove whitespace, hyphen variants, variant kanji, the ga/ka/ke variants, the no variants, kanji numerals (before chome, ban, go).
//      The same transform is applied to the dictionary (ABR names) and to the address, so even if it over-normalizes, both sides become the same.
//   2. Prefecture (optional) -> municipality (county, or ward of a designated city; longest match) -> town block (oaza, chome, koaza; longest match; the "oaza" and "aza" prefixes are skipped)
//      -> block and building numbers (forms like 1-ban 2-go, 1-2-3, 1-banchi no 2).
//   3. If the municipality is unknown (no prefecture and the name exists in two prefectures, such as Fuchu City), pick the one that matches further down to the town block. A tie decides nothing.
//
// The normalization rules follow abr-geocoder of the Digital Agency (MIT): NFKC, variant table, kanji numerals, hyphen variants, the oaza and aza prefixes.
// abr-geocoder became a Go HTTP server in v3 and cannot be used as a library (the v2 npm package is no longer maintained), so it is not used here.
// Must not depend on Node APIs (also used by web UI guessing and golden tests). Core functions are not imported (only contract types).

import type { AddressParser, GeocodeDictionaryRow, GeocodePlace, GeocoderDef, GeocodeStepDef } from "kazamap-plugin-api"
import { CITY_ROWS } from "./cities.gen"
import { PREFECTURES } from "./prefectures"

/** Maximum address length (only the head of a longer value is looked at). */
const ADDRESS_MAX = 256

// ------------------------------------------------------------------ Form for comparison

/**
 * Variant and old-style kanji -> common kanji (spelling variation in addresses; the frequent ones of the abr-geocoder table).
 * Compatibility kanji that NFKC already maps (e.g. U+FA11) are left to NFKC.
 */
const VARIANTS: Record<string, string> = {
    "嵜": "崎", "髙": "高", "邊": "辺", "邉": "辺", "澤": "沢", "濱": "浜", "濵": "浜", "檜": "桧", "槇": "槙", "眞": "真",
    "德": "徳", "藏": "蔵", "國": "国", "廣": "広", "櫻": "桜", "增": "増", "惠": "恵", "竈": "竃", "舘": "館", "曾": "曽", "籠": "篭",
    "瀨": "瀬", "條": "条", "淺": "浅", "龜": "亀", "龍": "竜", "鷗": "鴎", "冨": "富", "嶋": "島", "嶌": "島", "峯": "峰", "塲": "場",
    "穗": "穂", "斎": "斉", "齋": "斉", "齊": "斉", "渕": "淵", "渊": "淵", "壽": "寿", "盃": "杯", "螢": "蛍", "萬": "万", "驛": "駅",
    "聯": "連", "實": "実", "圓": "円", "會": "会", "縣": "県", "區": "区", "鄕": "郷", "黑": "黒", "靑": "青",
    // The ga/ka/ke variants (as in Ryugasaki, Jiyugaoka) and the no variants (as in Sannomiya) are unified to one character (not distinguished inside a place name).
    "ヶ": "ケ", "ヵ": "ケ", "が": "ケ", "ガ": "ケ", "个": "ケ", "の": "ノ", "之": "ノ",
}
const VARIANT_RE = new RegExp(`[${Object.keys(VARIANTS).join("")}]`, "gu")

/**
 * Hyphen variants -> "-" (same table as NormalizeHyphen in the core shared/ingest/normalize.ts; copied because packs do not import core functions).
 * The long vowel marks are converted only when between digits.
 */
const HYPHEN_RE = /[˗‐‑‒–—―⁃⁻−▬─━╴╶╼╺╾➖﹘﹣－]/gu
const PROLONGED_RE = /([0-9０-９])[ーｰ]([0-9０-９])/g
const normalizeHyphen = (s: string) => s.replace(PROLONGED_RE, "$1-$2").replace(PROLONGED_RE, "$1-$2").replace(HYPHEN_RE, "-")

const KANJI_DIGITS: Record<string, number> = { "〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 }
const KANJI_UNITS: Record<string, number> = { "十": 10, "百": 100, "千": 1000 }

/** Kanji numerals -> number (e.g. 23, 105, 20 written in kanji). null if unreadable. */
export const KanjiToNumber = (s: string): number | null => {
    if (!s) { return null }
    if ([...s].every(c => c in KANJI_DIGITS)) {
        return Number([...s].map(c => KANJI_DIGITS[c]).join(""))
    }
    let total = 0
    let current: number | null = null
    for (const c of s) {
        if (c in KANJI_DIGITS) {
            if (current !== null) { return null }
            current = KANJI_DIGITS[c]
        } else if (c in KANJI_UNITS) {
            total += (current ?? 1) * KANJI_UNITS[c]
            current = null
        } else {
            return null
        }
    }
    return total + (current ?? 0)
}

/** Kanji numerals become digits only before chome, ban, go or jiwari (kanji in place names such as Mita and Tokamachi are kept; "Ichibancho" becomes "1bancho" on both sides).
 * The unit is optional so that a run without one is matched once and left as is (a required unit retries from every character of a long run). */
const KANJI_NUMBER_RE = /([〇零一二三四五六七八九十百千]+)(丁目|番|号|地割)?/gu

/** Form for comparing address and dictionary names. */
export const AddressKey = (s: string): string => normalizeHyphen(s.normalize("NFKC"))
    .replace(/[\s　]+/gu, "")
    .replace(VARIANT_RE, c => VARIANTS[c])
    .replace(KANJI_NUMBER_RE, (m, n: string, unit: string | undefined) => {
        if (unit === undefined) { return m }
        const v = KanjiToNumber(n)
        return v === null ? m : `${v}${unit}`
    })
    .slice(0, ADDRESS_MAX)

// ------------------------------------------------------------------ Dictionary

/**
 * One row of the town block reference data (a table combining ABR mt_town, mt_city and mt_pref; column roles of jp.abr_town in references.ts).
 * A prefecture row has city null, and a municipality row has machiaza_id null.
 */
interface TownRow {
    lg_code: string
    machiaza_id: string | null
    pref: string | null
    county: string | null
    city: string | null
    ward: string | null
    oaza_cho: string | null
    chome: string | null
    koaza: string | null
    /** Whether residential addresses are in effect ("1"). Numbers in a town block without it are lot numbers, so block and building numbers are not looked up. */
    rsdt_addr_flg: string | null
    /** Abolished town block (if there is a row with the same name, the one not abolished is chosen). */
    ablt_date: string | null
}

/** Generated prefecture and municipality rows (cities.gen.ts; not town block rows, so machiaza_id is null). */
const BUILTIN_CITY_ROWS: TownRow[] = CITY_ROWS.map(([lg_code, pref, county, city, ward]) => ({
    lg_code, machiaza_id: null, pref: pref || null, county: county || null, city: city || null, ward: ward || null,
    oaza_cho: null, chome: null, koaza: null, rsdt_addr_flg: null, ablt_date: null,
}))

/** Precision (values of column geocode_level; abr-geocoder match_level names with a namespace). */
const LEVEL = {
    pref: "jp.pref", city: "jp.city", choaza: "jp.choaza", choaza_detail: "jp.choaza_detail",
    rsdtdsp_blk: "jp.rsdtdsp_blk", rsdtdsp_rsdt: "jp.rsdtdsp_rsdt", parcel: "jp.parcel",
    // Frame only (no steps; an extension pack that brings that data declares them).
    house_no: "jp.house_no", house_sub: "jp.house_sub", building: "jp.building",
} as const

interface CityEntry {
    lg_code: string
    /** lg_code of the prefecture (its coordinate is used when the municipality has none). */
    pref_code: string | null
    pref: string
    /** For display (prefecture + county + city + ward). */
    label: string
}

interface TownEntry {
    /** An oaza/town name without chome or koaza that has no row of its own (e.g. an oaza that only has 1-chome and 2-chome rows) is null. PG builds the coordinate from the centroid of the chome representative points. */
    machiaza_id: string | null
    /** Oaza/town name (when a town block has no representative point, PG falls back to the oaza representative point or the centroid of the chome; most ABR koaza have no representative point). */
    oaza: string | null
    level: typeof LEVEL.choaza | typeof LEVEL.choaza_detail
    rsdt: boolean
    /** For display (oaza/town + chome + koaza). */
    label: string
    abolished: boolean
    /** Oaza that has chome (the 1 in "Omokage 1-2-3" is read as the chome). */
    hasChome: boolean
    oazaKey: string
}

interface TownIndex {
    byKey: Map<string, TownEntry>
    maxKeyLength: number
}

/** Parsing fields (JP_ABR_GEOCODER.fields; PG looks up the coordinate with the step declaration). */
const FIELDS = [
    "town_level", "pref_code", "lg_code", "machiaza_id", "oaza", "blk_num", "rsdt_num", "rsdt_num2", "prc_num1", "prc_num2", "prc_num3",
    "addr_pref", "addr_city", "addr_town", "addr_oaza",
] as const
type Parsed = Record<(typeof FIELDS)[number], string | null>

const EMPTY: Parsed = Object.fromEntries(FIELDS.map(f => [f, null])) as Parsed

const filled = (s: string | null | undefined): s is string => typeof s === "string" && s.trim() !== ""

const prefectureKeys = PREFECTURES.map(p => ({ name: p as string, key: AddressKey(p) }))

/** Residential address numbers (forms like 1-ban 2-go, 1-2-3, 1-banchi no 2, 1-ban) and lot numbers (like 123-banchi 4, 123-4). Applied to the key form (half-width digits, "no" as katakana no). */
const NUMBER_RE = /^(\d+)(?:番地?(?:ノ|-)?|-|ノ)?(?:(\d+)(?:号|-|ノ|番地?)?(?:(\d+)号?)?)?/u
/** Chome written in digits (like "Omokage 1-2-3", "Omokage 1-chome"). */
const CHOME_RE = /^(\d+)(?:丁目|丁|-|ノ)/u

const trimNumber = (s: string | undefined) => s === undefined ? null : String(Number(s))

/**
 * The address parser. base is the prefecture and municipality rows of the reference data (rows with empty machiaza_id).
 * Town block rows are passed later per municipality (addPartition; the core reads only the needed municipalities from PG).
 */
class AbrAddressParser implements AddressParser {
    private cities = new Map<string, CityEntry[]>()
    private prefCodes = new Map<string, string>()
    private maxCityKeyLength = 0
    private towns = new Map<string, TownIndex>()

    constructor(rows: Iterable<TownRow>) {
        const cityRows: TownRow[] = []
        // Prefectures and municipalities first come from the generated list derived from the region master (so municipalities are read without any import).
        // Rows of imported reference data are added later (duplicates of the same lg_code are dropped).
        for (const r of [...BUILTIN_CITY_ROWS, ...rows]) {
            if (r.machiaza_id !== null) { continue }
            if (!filled(r.city) && filled(r.pref)) { this.prefCodes.set(r.pref, r.lg_code) }
            else if (filled(r.city)) { cityRows.push(r) }
        }
        for (const r of cityRows) {
            const pref = r.pref ?? ""
            const entry: CityEntry = {
                lg_code: r.lg_code, pref_code: this.prefCodes.get(pref) ?? null, pref,
                label: [r.pref, r.county, r.city, r.ward].filter(filled).join(""),
            }
            // The county is often omitted. A ward of a designated city is written right after the city (a ward name alone, like Chuo-ku, overlaps in Sapporo, Chiba, Tokyo and others, so it is not accepted).
            const names = new Set([[r.county, r.city, r.ward], [r.city, r.ward]].map(parts => parts.filter(filled).join("")))
            for (const name of names) {
                const key = AddressKey(name)
                this.maxCityKeyLength = Math.max(this.maxCityKeyLength, key.length)
                const list = this.cities.get(key) ?? []
                if (!list.some(c => c.lg_code === entry.lg_code)) { list.push(entry) }
                this.cities.set(key, list)
            }
        }
    }

    /** Whether the town blocks of the municipality are loaded. */
    hasPartition(lgCode: string) {
        return this.towns.has(lgCode)
    }

    /** Adds the town block rows of a municipality (all rows of the same lg_code together). */
    addPartition(lgCode: string, rows: GeocodeDictionaryRow[]) {
        const byKey = new Map<string, TownEntry>()
        const put = (key: string, e: TownEntry) => {
            const current = byKey.get(key)
            // With the same name, a row that is not abolished and an actual row are preferred over an oaza-only placeholder row.
            if (!current || (current.abolished && !e.abolished) || (current.machiaza_id === null && e.machiaza_id !== null && current.abolished === e.abolished)) {
                byKey.set(key, e)
            }
        }
        const list = (rows as unknown as TownRow[]).filter(r => r.machiaza_id !== null && filled(r.oaza_cho ?? r.koaza))
        const chomeOazas = new Set(list.filter(r => filled(r.chome)).map(r => AddressKey(r.oaza_cho ?? "")))
        for (const r of list) {
            const oazaKey = AddressKey(r.oaza_cho ?? "")
            const detail = filled(r.chome) || filled(r.koaza)
            const e: TownEntry = {
                machiaza_id: r.machiaza_id, oaza: r.oaza_cho ?? null, level: detail ? LEVEL.choaza_detail : LEVEL.choaza, rsdt: r.rsdt_addr_flg === "1",
                label: [r.oaza_cho, r.chome, r.koaza].filter(filled).join(""), abolished: filled(r.ablt_date),
                hasChome: chomeOazas.has(oazaKey), oazaKey,
            }
            put(AddressKey([r.oaza_cho, r.chome, r.koaza].filter(filled).join("")), e)
            // A row with both chome and koaza also accepts the form without the koaza.
            if (filled(r.chome) && filled(r.koaza)) { put(AddressKey([r.oaza_cho, r.chome].filter(filled).join("")), { ...e, label: [r.oaza_cho, r.chome].filter(filled).join("") }) }
            // An oaza that has only chome rows is accepted by the oaza alone (the coordinate is the centroid of the chome).
            if (filled(r.chome) && filled(r.oaza_cho)) {
                put(oazaKey, { ...e, machiaza_id: null, level: LEVEL.choaza, rsdt: false, label: r.oaza_cho })
            }
        }
        let maxKeyLength = 0
        for (const k of byKey.keys()) { maxKeyLength = Math.max(maxKeyLength, k.length) }
        this.towns.set(lgCode, { byKey, maxKeyLength })
    }

    /** The rest after skipping the prefecture, and the prefecture name (null if none). */
    private splitPref(key: string): { pref: string | null, rest: string } {
        const p = prefectureKeys.find(p => key.startsWith(p.key))
        return p ? { pref: p.name, rest: key.slice(p.key.length) } : { pref: null, rest: key }
    }

    /** Municipality candidates (longest match; within the prefecture if there is one). */
    private matchCities(pref: string | null, rest: string): { entries: CityEntry[], rest: string } | null {
        for (let n = Math.min(rest.length, this.maxCityKeyLength); n > 0; n--) {
            const list = this.cities.get(rest.slice(0, n))
            const entries = list?.filter(c => pref === null || c.pref === pref)
            if (entries && entries.length > 0) { return { entries, rest: rest.slice(n) } }
        }
        return null
    }

    /** From an address, the lg_code candidates of municipalities (decides which municipalities' town blocks to load; the first step, before reading from PG). */
    partitions(address: string): string[] {
        const { pref, rest } = this.splitPref(AddressKey(address))
        return this.matchCities(pref, rest)?.entries.map(c => c.lg_code) ?? []
    }

    /** Town block (longest match). The oaza and aza prefixes are skipped. */
    private matchTown(index: TownIndex, rest: string): { entry: TownEntry, rest: string } | null {
        const lookup = (s: string) => {
            for (let n = Math.min(s.length, index.maxKeyLength); n > 0; n--) {
                const e = index.byKey.get(s.slice(0, n))
                if (e) { return { entry: e, length: n } }
            }
            return null
        }
        const s = rest.replace(/^大?字/u, "")
        const hit = lookup(s)
        if (!hit) { return null }
        let { entry, length } = hit
        let tail = s.slice(length)
        // Skip "aza" and "koaza" after the oaza, down to the koaza.
        if (/^小?字/u.test(tail)) {
            const t = tail.replace(/^小?字/u, "")
            const longer = lookup(s.slice(0, length) + t)
            if (longer && longer.length > length) {
                entry = longer.entry
                tail = t.slice(longer.length - length)
                length = longer.length
            }
        }
        // Chome written in digits (matched down to the oaza, and the oaza has chome).
        if (entry.hasChome && entry.oazaKey === s.slice(0, length)) {
            const m = CHOME_RE.exec(tail)
            const chome = m ? index.byKey.get(`${entry.oazaKey}${Number(m[1])}丁目`) : undefined
            if (m && chome) {
                entry = chome
                tail = tail.slice(m[0].length)
            }
        }
        return { entry, rest: tail }
    }

    /**
     * Parses an address. Town blocks are looked up only in municipalities added with addPartition (without any, only down to the municipality).
     * If nothing matches, everything is null (PG finds no coordinate and the result is unknown). If a town block matches, town_level holds its precision (used when it falls back to numbers).
     */
    parse(address: string): Parsed {
        const { pref, rest } = this.splitPref(AddressKey(address))
        const cities = this.matchCities(pref, rest)
        if (!cities) {
            const prefCode = pref ? this.prefCodes.get(pref) ?? null : null
            return prefCode ? { ...EMPTY, pref_code: prefCode, addr_pref: pref, addr_city: pref, addr_town: pref, addr_oaza: pref } : EMPTY
        }
        // Read down to the town block per candidate and take the one read furthest (a tie decides nothing; e.g. Fuchu City without a prefecture).
        const tries = cities.entries.map(city => {
            const index = this.towns.get(city.lg_code)
            const town = index ? this.matchTown(index, cities.rest) : null
            return { city, town }
        })
        const score = (t: (typeof tries)[number]) => t.town ? cities.rest.length - t.town.rest.length : 0
        const best = Math.max(...tries.map(score))
        const winners = tries.filter(t => score(t) === best)
        if (winners.length !== 1) { return EMPTY }
        const { city, town } = winners[0]
        const base: Parsed = {
            ...EMPTY, pref_code: city.pref_code, lg_code: city.lg_code,
            addr_pref: city.pref || null, addr_city: city.label, addr_town: city.label, addr_oaza: city.label,
        }
        if (!town) { return base }
        const t = town.entry
        const parsed: Parsed = {
            ...base, town_level: t.level, machiaza_id: t.machiaza_id, oaza: t.oaza, addr_town: city.label + t.label, addr_oaza: city.label + (t.oaza ?? t.label),
        }
        const m = t.machiaza_id !== null ? NUMBER_RE.exec(town.rest) : null
        if (!m) { return parsed }
        // Numbers in an area without residential addresses are lot numbers (PG looks them up only when lot number reference data exists; otherwise the town block precision is used).
        if (!t.rsdt) {
            return { ...parsed, prc_num1: trimNumber(m[1]), prc_num2: trimNumber(m[2]), prc_num3: trimNumber(m[3]) }
        }
        return { ...parsed, blk_num: trimNumber(m[1]), rsdt_num: trimNumber(m[2]), rsdt_num2: trimNumber(m[3]) }
    }
}

// ------------------------------------------------------------------ Steps that look up coordinates (the core turns them into SQL)

const f = (field: (typeof FIELDS)[number]) => ({ field })
const CURRENT = { role: "ablt_date" }
const TOWN_KEY: [string, string][] = [["lg_code", "lg_code"], ["machiaza_id", "machiaza_id"]]

/**
 * Fine -> coarse: residence (down to the building sub-number -> building) -> city block -> lot number (below it -> sub-number -> banchi) -> town block -> oaza representative point (most ABR koaza have none)
 * -> centroid of the representative points of town blocks inside the oaza (an oaza with only chome rows) -> municipality -> prefecture. If several rows share a key, the one not abolished.
 * If the reference data for city blocks, residences or lot numbers is missing, that step is not used (precision falls to the town block).
 */
const STEPS: GeocodeStepDef[] = [
    {
        level: LEVEL.rsdtdsp_rsdt, reference: "jp.abr_residence", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["blk_num", "blk_num"], ["rsdt_num", "rsdt_num"], ["rsdt_num2", "rsdt_num2"]],
        address: [f("addr_town"), f("blk_num"), "番", f("rsdt_num"), "号", "-", f("rsdt_num2")],
    },
    {
        level: LEVEL.rsdtdsp_rsdt, reference: "jp.abr_residence", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["blk_num", "blk_num"], ["rsdt_num", "rsdt_num"]], where: { absent: ["rsdt_num2"] },
        address: [f("addr_town"), f("blk_num"), "番", f("rsdt_num"), "号"],
    },
    {
        level: LEVEL.rsdtdsp_blk, reference: "jp.abr_block", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["blk_num", "blk_num"]],
        address: [f("addr_town"), f("blk_num"), "番"],
    },
    // Lot numbers go banchi -> sub-number -> below; if it does not match, drop the lower digits.
    {
        level: LEVEL.parcel, reference: "jp.abr_parcel", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["prc_num1", "prc_num1"], ["prc_num2", "prc_num2"], ["prc_num3", "prc_num3"]],
        address: [f("addr_town"), f("prc_num1"), "番地", f("prc_num2"), "-", f("prc_num3")],
    },
    {
        level: LEVEL.parcel, reference: "jp.abr_parcel", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["prc_num1", "prc_num1"], ["prc_num2", "prc_num2"]], where: { absent: ["prc_num3"] },
        address: [f("addr_town"), f("prc_num1"), "番地", f("prc_num2")],
    },
    {
        level: LEVEL.parcel, reference: "jp.abr_parcel", point: "first", current: CURRENT,
        match: [...TOWN_KEY, ["prc_num1", "prc_num1"]], where: { absent: ["prc_num2", "prc_num3"] },
        address: [f("addr_town"), f("prc_num1"), "番地"],
    },
    // Town block (machiaza_id). Precision is the parsing precision of the town block (oaza/town or chome/koaza).
    { level: f("town_level"), reference: "jp.abr_town", point: "first", current: CURRENT, match: TOWN_KEY, address: [f("addr_town")] },
    // Representative point of a row with only an oaza/town (no chome or koaza).
    {
        level: LEVEL.choaza, reference: "jp.abr_town", point: "first", current: CURRENT,
        match: [["lg_code", "lg_code"], ["oaza", "oaza_cho"]], where: { present: ["machiaza_id"], absent: ["chome", "koaza"] },
        address: [f("addr_oaza")],
    },
    // Centroid of the representative points of town blocks inside an oaza (an oaza with only chome rows; those not abolished).
    {
        level: LEVEL.choaza, reference: "jp.abr_town", point: "centroid", current: { ...CURRENT, only: true },
        match: [["lg_code", "lg_code"], ["oaza", "oaza_cho"]], where: { present: ["machiaza_id"] },
        address: [f("addr_oaza")],
    },
    // Municipality and prefecture: representative point of the region master jp.area (the standard that works without any import; lg_code is the 6 digits with check digit, as in ABR).
    { level: LEVEL.city, reference: "jp.area", point: "first", match: [["lg_code", "extra.lg_code"]], address: [f("addr_city")] },
    { level: LEVEL.pref, reference: "jp.area", point: "first", match: [["pref_code", "extra.lg_code"]], address: [f("addr_pref")] },
]

// ------------------------------------------------------------------ Address-like columns (guessing)

/** Names of address-like columns (partial match, NFKC, lowercase). */
const ADDRESS_NAME_HINTS = ["住所", "所在地", "所在", "address", "addr"]
const JAPANESE_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const PREFECTURE_HEAD_RE = new RegExp(`^\\s*(${PREFECTURES.join("|")})`)

/**
 * Whether this looks like an address column (geocode guess). At least half of the non-empty values start with a prefecture, or
 * the column name looks like an address and at least 90% of non-empty values contain Japanese characters (addresses without a prefecture, like one in Chiyoda ward).
 */
export const LooksLikeJapaneseAddressColumn = (name: string, values: (string | null)[]): boolean => {
    const list = values.filter((v): v is string => v !== null && v.trim() !== "")
    if (list.length === 0) { return false }
    if (list.filter(v => PREFECTURE_HEAD_RE.test(v.normalize("NFKC"))).length * 2 >= list.length) { return true }
    const n = name.normalize("NFKC").toLowerCase()
    return ADDRESS_NAME_HINTS.some(h => n.includes(h)) && list.filter(v => JAPANESE_RE.test(v)).length >= list.length * 0.9
}

/**
 * Town blocks for the search box (one row of scenario jp.abr.town -> one entry; "create" puts it in the system geocode_places).
 * Prefecture and municipality rows (empty machiaza_id) and abolished town blocks are excluded (prefectures and municipalities are looked up from the master).
 * code is municipality code + "-" + town block id (the id is unique within a municipality); parentCode is the municipality code;
 * name is prefecture + county + city + ward + oaza/town + chome + koaza (the whole address as readable).
 */
const townPlace = (row: Record<string, string | null>): GeocodePlace | null => {
    const { lg_code: lg, machiaza_id: id } = row
    if (!filled(lg) || !filled(id) || filled(row.ablt_date)) { return null }
    const local = [row.oaza_cho, row.chome, row.koaza].filter(filled).join("")
    if (!local) { return null }
    // Reading: if oaza/town or chome/koaza is empty (some rows are empty because the source is municipal material), adding it with the gap would match a different reading, so no reading is added.
    const parts = [row.oaza_cho, row.chome, row.koaza]
    const kanaParts = [row.oaza_cho_kana, row.chome_kana, row.koaza_kana]
    const kanaComplete = parts.every((v, i) => !filled(v) || filled(kanaParts[i]))
    const kanaLocal = kanaComplete ? kanaParts.filter(filled).join("") : ""
    const kanaHead = [row.pref_kana, row.city_kana, row.ward_kana].filter(filled).join("")
    return {
        level: filled(row.chome) || filled(row.koaza) ? LEVEL.choaza_detail : LEVEL.choaza,
        code: `${lg.trim()}-${id.trim()}`,
        parentCode: lg.trim(),
        name: [row.pref, row.county, row.city, row.ward].filter(filled).join("") + local,
        nameLocal: local,
        ...(kanaLocal ? { kanaLocal, kana: kanaHead + kanaLocal } : {}),
    }
}

export const JP_ABR_GEOCODER: GeocoderDef = {
    id: "jp.abr",
    label: { ja_JP: "アドレス・ベース・レジストリ（デジタル庁）", en_US: "Address Base Registry (Digital Agency)" },
    standardLabel: { ja_JP: "日本の住所", en_US: "Addresses in Japan" },
    hint: {
        ja_JP: "住居表示の無い地区の番地（地番）は、地番の参照データを取り込んだ市区町村だけ引きます（無ければ町字の代表点になります）。",
        en_US: "Lot numbers (chiban) outside residential-address areas are matched only in municipalities whose lot data is imported (otherwise the town point is used).",
    },
    levels: [
        { id: LEVEL.pref, aliases: ["pref"], rank: "admin1", label: { ja_JP: "都道府県", en_US: "Prefecture" } },
        { id: LEVEL.city, aliases: ["city"], rank: "admin2", label: { ja_JP: "市区町村", en_US: "Municipality" } },
        { id: LEVEL.choaza, aliases: ["choaza"], rank: "locality", label: { ja_JP: "大字・町", en_US: "Oaza / town" } },
        { id: LEVEL.choaza_detail, aliases: ["choaza_detail"], rank: "sublocality", label: { ja_JP: "丁目・小字", en_US: "Chome / koaza" } },
        { id: LEVEL.rsdtdsp_blk, aliases: ["rsdtdsp_blk"], rank: "block", label: { ja_JP: "街区（番）", en_US: "Block (ban)" } },
        { id: LEVEL.rsdtdsp_rsdt, aliases: ["rsdtdsp_rsdt"], rank: "address", label: { ja_JP: "住居（号）", en_US: "Residence (go)" } },
        { id: LEVEL.parcel, aliases: ["parcel"], rank: "address", label: { ja_JP: "地番", en_US: "Lot number" }, advanced: true },
        // Frame only (no steps). For extension packs that bring detailed reference data. Hidden on screen by default.
        { id: LEVEL.house_no, rank: "address", label: { ja_JP: "戸番", en_US: "House number" }, advanced: true },
        { id: LEVEL.house_sub, rank: "address", label: { ja_JP: "枝番", en_US: "House number (branch)" }, advanced: true },
        { id: LEVEL.building, rank: "address", label: { ja_JP: "建物名", en_US: "Building name" }, advanced: true },
    ],
    references: [
        // The first is the region master (down to the municipality without any import). Town blocks and below only when imported reference data exists (endpoint).
        { master: "jp.area", levels: ["pref", "municipality", "ward"], required: true },
        { kind: "jp.abr_town", required: false },
        { kind: "jp.abr_block", required: false, recommended: true },
        { kind: "jp.abr_residence", required: false, recommended: true },
        // Lot numbers are not used by default (an optional route).
        { kind: "jp.abr_parcel", required: false },
    ],
    dictionary: {
        reference: "jp.abr_town",
        columns: ["lg_code", "machiaza_id", "pref", "county", "city", "ward", "oaza_cho", "chome", "koaza", "rsdt_addr_flg", "ablt_date"],
        base: { absent: ["machiaza_id"] },
        partition: { role: "lg_code", where: { present: ["machiaza_id"] } },
    },
    fields: [...FIELDS],
    createParser: rows => new AbrAddressParser(rows as unknown as TownRow[]),
    steps: STEPS,
    searchPlaces: [{ scenario: "jp.abr.town", place: townPlace }],
    looksLike: LooksLikeJapaneseAddressColumn,
    ai: "\"jp.abr\" geocodes Japanese addresses with the Address Base Registry",
}
