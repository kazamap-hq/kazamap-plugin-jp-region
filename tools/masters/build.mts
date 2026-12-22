// Builds the Japan region master (jp.area) data file data/masters/jp_area.jsonl and shared/prefectures.gen.ts.
// The master is the source of truth; the prefecture constants (PREFECTURES) are also built from it. The output is committed to git (builds do not fetch from outside every time).
//
//   cd api && npx tsx ../plugins/all_jp/jp/tools/masters/build.mts [--cache <dir>] [--keep]
//   --cache <dir>  where fetched files are stored (default: kazamap-jp-masters in the OS temp directory; the two N03 zips are about 860 MB)
//   --keep         keep the working PostGIS container instead of removing it (for investigation; named kz-jp-masters)
//                  When removing it, remove the anonymous data volume too (docker rm -f -v; leaving it eats several GB of the colima VM disk each time).
//
// Needs: docker, unzip and the network (Statistics LOD, Ministry of Internal Affairs and Communications, National Land Numerical Information). No npm dependencies (Node standard library only).
// After building, check the master rows with `cd api && npx tsx ../plugin-api/check.ts ../plugins/all_jp/jp` (the same CheckMasterRows the core runs before copying).
//
// Sources and steps:
// 1. Names, parent-child relations and validity periods come from the e-Stat Statistics LOD (standard area codes; CC BY 4.0), fetched 5000 rows at a time with SPARQL. The edition (C22138-20240101) is kept as is.
//    Validity is [dcterms:issued, dcterms:valid). Levels are prefecture, municipality (including special wards and designated cities themselves) and ward of a designated city.
//    Counties and subprefectures are not levels; only their names go into the municipality's extra.
// 2. Compare the Ministry of Internal Affairs and Communications "national local government codes" (the current list) with the LOD's 6-digit codes (with check digit) as of today, and stop if they differ.
// 3. Geometry comes from National Land Numerical Information N03 (2026-01-01 edition; abolished wards from the 2023-01-01 edition), in a PostGIS container with GEOS 3.12 or later:
//    drop islands under 1 ha (keep the largest part of each code) -> ST_CoverageClean (by region, then regrouped, twice) -> ST_CoverageSimplify 0.001 degrees
//    -> snap to a 5-digit grid with ST_ReducePrecision -> TWKB with 5 digits as base64. Shapes of designated cities and prefectures are the union of simplified wards and municipalities (ST_CoverageUnion).
//    Geometry is attached only to the edition valid at the time of N03 (other editions have none). bbox is the extent before dropping islands; the representative point is ST_PointOnSurface of the simplified shape.

import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PACK_DIR = path.resolve(HERE, "../..")
const OUT_JSONL = path.join(PACK_DIR, "data/masters/jp_area.jsonl")
const OUT_GEN = path.join(PACK_DIR, "shared/prefectures.gen.ts")

const args = process.argv.slice(2)
const argOf = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const CACHE = path.resolve(argOf("cache") ?? path.join(tmpdir(), "kazamap-jp-masters"))
const KEEP = args.includes("--keep")

// ------------------------------------------------------------------ Sources

const LOD_ENDPOINT = "https://data.e-stat.go.jp/lod/sparql/alldata/query"
/** Maximum rows per response (it was cut at 10000). */
const LOD_PAGE = 5000
/** The current list of national local government codes of the Ministry of Internal Affairs and Communications (https://www.soumu.go.jp/denshijiti/code.html; the URL changes when it is updated). */
const SOUMU_URL = "https://www.soumu.go.jp/main_content/000925835.xlsx"
/** N03 (National Land Numerical Information Administrative Area). Pinned by the zip's sha256. encoding is the .dbf encoding (the 2023 edition has no .cpg and is Shift_JIS). */
const N03 = [
    {
        src: "2026", date: "2026-01-01", url: "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_GML.zip",
        sha256: "1f714fca019e22e6f84012dba420384fc7b49c6ad8bd0a867ab1cfb593a78477", shp: "N03-20260101.shp", encoding: "UTF-8",
    },
    {
        src: "2023", date: "2023-01-01", url: "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2023/N03-20230101_GML.zip",
        sha256: "d0cf37cf450438a62b14007179cbc7bd47b085f20465f6a32f7eaad8ac962e7a", shp: "N03-23_230101.shp", encoding: "CP932",
    },
] as const
/** GEOS 3.14 and PostGIS 3.6 (ST_CoverageClean needs 3.6 and ST_CoverageSimplify needs GEOS 3.12). An alpine image that also runs on arm64, pinned by digest. */
const POSTGIS_IMAGE = "imresamu/postgis:17-3.6-alpine@sha256:1295532f3dc4a13b83354176544ee60d2b9be27ce00e5a6746c42b29037dce5f"
const CONTAINER = "kz-jp-masters"

/** Simplification tolerance (degrees) and the area of islands to drop (m2). */
const TOLERANCE = 0.001
const MIN_PART_M2 = 10_000
/** Upper bound of invalid edges left after repair (20 in a trial run; stop and review if it grows). */
const MAX_INVALID_EDGES = 40

// ------------------------------------------------------------------ Helpers

const log = (...a: unknown[]) => console.log("[jp-masters]", ...a)
const fail = (message: string): never => { console.error("[jp-masters]", message); process.exit(1) }

const sha256File = async (file: string) => {
    const h = createHash("sha256")
    await pipeline(createReadStream(file), h)
    return h.digest("hex")
}

/** Downloads url into cache (reuses it if present; verifies it if sha256 is given). */
const download = async (url: string, name: string, sha256?: string): Promise<string> => {
    mkdirSync(CACHE, { recursive: true })
    const file = path.join(CACHE, name)
    if (!existsSync(file)) {
        log("download", url)
        const res = await fetch(url)
        if (!res.ok || !res.body) { fail(`download failed: ${url} (${res.status})`) }
        await pipeline(Readable.fromWeb(res.body as never), createWriteStream(`${file}.part`))
        renameSync(`${file}.part`, file)
    }
    if (sha256 && await sha256File(file) !== sha256) { fail(`sha256 mismatch: ${file}（出典が差し替わった。中身を見てから定数を直す）`) }
    return file
}

const run = (cmd: string, argv: string[], input?: string): string => {
    const r = spawnSync(cmd, argv, { input, encoding: "utf8", maxBuffer: 1 << 30 })
    if (r.status !== 0) { fail(`${cmd} ${argv.slice(0, 4).join(" ")} … failed:\n${r.stderr || r.stdout}`) }
    return r.stdout
}

/** RFC 4180 CSV (text/csv of SPARQL). */
const parseCsv = (text: string): string[][] => {
    const rows: string[][] = []
    let row: string[] = []
    let cell = ""
    let quoted = false
    for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (quoted) {
            if (c === "\"" && text[i + 1] === "\"") { cell += "\""; i++ } else if (c === "\"") { quoted = false } else { cell += c }
        } else if (c === "\"") { quoted = true } else if (c === ",") { row.push(cell); cell = "" } else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") { i++ }
            row.push(cell); rows.push(row); row = []; cell = ""
        } else { cell += c }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row) }
    return rows
}

// ------------------------------------------------------------------ 1. Statistics LOD

const PREFIXES = `PREFIX sacs: <http://data.e-stat.go.jp/lod/terms/sacs#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX ic: <http://imi.go.jp/ns/core/rdf#>
`

/** Fetches a SELECT 5000 rows at a time, keeping ORDER BY (rows without the header; fetched pages are kept in cache). */
const sparql = async (name: string, select: string): Promise<string[][]> => {
    const file = path.join(CACHE, `lod_${name}.csv`)
    if (!existsSync(file)) {
        const rows: string[][] = []
        let header: string[] | null = null
        for (let offset = 0; ; offset += LOD_PAGE) {
            const query = `${PREFIXES}${select} LIMIT ${LOD_PAGE} OFFSET ${offset}`
            const res = await fetch(`${LOD_ENDPOINT}?${new URLSearchParams({ query })}`, { headers: { Accept: "text/csv" } })
            if (!res.ok) { fail(`LOD ${name}: ${res.status} ${await res.text()}`) }
            const page = parseCsv(await res.text()).filter(r => r.some(c => c !== ""))
            header ??= page[0]
            rows.push(...page.slice(1))
            log(`LOD ${name}: ${rows.length}`)
            if (page.length - 1 < LOD_PAGE) { break }
        }
        mkdirSync(CACHE, { recursive: true })
        writeFileSync(file, [header!, ...rows].map(r => r.map(c => /[",\n]/.test(c) ? `"${c.replaceAll("\"", "\"\"")}"` : c).join(",")).join("\n") + "\n")
    }
    return parseCsv(readFileSync(file, "utf8")).filter(r => r.some(c => c !== "")).slice(1)
}

const SAC = "http://data.e-stat.go.jp/lod/sac/"
const CLS = "http://data.e-stat.go.jp/lod/terms/sacs#"

interface LodVersion {
    s: string
    id: string
    issued: string
    valid: string | null
    classes: Set<string>
    name: string
    checkDigit: string | null
    en?: string
    kana?: string
    parents: Set<string>
}

const loadLod = async (): Promise<Map<string, LodVersion>> => {
    const versions = new Map<string, LodVersion>()
    for (const [s, id, issued, valid, cls, name, cd] of await sparql("versions", `SELECT ?s ?id ?issued ?valid ?cls ?name ?cd WHERE {
        ?s a sacs:StandardAreaCode ; dcterms:identifier ?id ; dcterms:issued ?issued ; sacs:administrativeClass ?cls ; ic:表記 ?name .
        OPTIONAL { ?s dcterms:valid ?valid } OPTIONAL { ?s sacs:checkDigit ?cd } } ORDER BY ?s ?cls ?name ?cd`)) {
        const v = versions.get(s) ?? { s, id, issued, valid: valid || null, classes: new Set<string>(), name, checkDigit: cd || null, parents: new Set<string>() }
        if (v.id !== id || v.issued !== issued || v.name !== name) { fail(`LOD: ${s} has two identifiers, dates or names`) }
        v.classes.add(cls.replace(CLS, ""))
        versions.set(s, v)
    }
    for (const [s, label, lang] of await sparql("labels", `SELECT ?s ?label ?lang WHERE { ?s a sacs:StandardAreaCode ; rdfs:label ?label .
        BIND(lang(?label) AS ?lang) FILTER(?lang IN ("en", "ja-hrkt")) } ORDER BY ?s ?lang ?label`)) {
        const v = versions.get(s)
        if (!v) { continue }
        if (lang === "en") { v.en ??= label } else { v.kana ??= label }
    }
    for (const [s, parent] of await sparql("parents", "SELECT ?s ?parent WHERE { ?s a sacs:StandardAreaCode ; dcterms:isPartOf ?parent } ORDER BY ?s ?parent")) {
        versions.get(s)?.parents.add(parent)
    }
    return versions
}

// ------------------------------------------------------------------ Master rows

type Level = "pref" | "municipality" | "ward"
interface Row {
    level: Level
    code: string
    parent?: string
    name: Record<string, string>
    validFrom?: string
    validTo?: string
    bbox?: [number, number, number, number]
    point?: [number, number]
    geometry?: string
    extra?: Record<string, string>
}

/** Municipality category (strongest first; one edition may have both City and DesignatedCity) -> extra.kind. */
const MUNICIPALITY_KINDS: [string, string][] = [
    ["DesignatedCity", "designated_city"], ["CoreCity", "core_city"], ["SpecialCity", "special_city"], ["SpecialWard", "special_ward"],
    ["City", "city"], ["Town", "town"], ["Village", "village"],
]
const levelOf = (v: LodVersion): Level | null =>
    v.classes.has("Prefecture") ? "pref" : v.classes.has("Ward") ? "ward" : MUNICIPALITY_KINDS.some(([c]) => v.classes.has(c)) ? "municipality" : null

const buildRows = (versions: Map<string, LodVersion>): Row[] => {
    const rows: Row[] = []
    for (const v of versions.values()) {
        const level = levelOf(v)
        if (!level) { continue }
        if (!/^\d{5}$/.test(v.id)) { fail(`LOD: ${v.s} has identifier ${v.id}`) }
        const extra: Record<string, string> = {}
        if (v.checkDigit) { extra.lg_code = v.id + v.checkDigit }
        if (v.kana) { extra.kana = v.kana }
        const parents = [...v.parents].map(p => versions.get(p)).filter((p): p is LodVersion => !!p)
        let parent: string | undefined
        if (level === "municipality") {
            parent = v.id.slice(0, 2)
            extra.kind = MUNICIPALITY_KINDS.find(([c]) => v.classes.has(c))![1]
            // Counties and subprefectures are names only.
            const district = [...new Set(parents.filter(p => p.classes.has("District")).map(p => p.name))].sort()
            const sub = [...new Set(parents.filter(p => p.classes.has("SubPrefecture")).map(p => p.name))].sort()
            if (district.length) { extra.district = district.join("・") }
            if (sub.length) { extra.subprefecture = sub.join("・") }
        } else if (level === "ward") {
            const cities = [...new Set(parents.filter(p => levelOf(p) === "municipality").map(p => p.id))]
            if (cities.length !== 1) { fail(`LOD: ward ${v.s} has parents ${cities.join(", ") || "(none)"}`) }
            parent = cities[0]
        }
        rows.push({
            level, code: level === "pref" ? v.id.slice(0, 2) : v.id, ...parent ? { parent } : {},
            name: { ja_JP: v.name, ...v.en ? { en_US: v.en } : {} },
            validFrom: v.issued, ...v.valid ? { validTo: v.valid } : {},
            ...Object.keys(extra).length ? { extra } : {},
        })
    }
    const order: Level[] = ["pref", "municipality", "ward"]
    return rows.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.code.localeCompare(b.code) || (a.validFrom ?? "").localeCompare(b.validFrom ?? "") || (a.validTo ?? "￿").localeCompare(b.validTo ?? "￿"))
}

const validAt = (r: Row, date: string) => (r.validFrom ?? "") <= date && (r.validTo === undefined || date < r.validTo) && r.validFrom !== r.validTo

// ------------------------------------------------------------------ 2. Compare with the Ministry's list

/** Rows of the xlsx whose first column is a 6-digit number (all sheets). Cell furigana (rPh) is not read. */
const soumuCodes = (file: string): Map<string, string> => {
    const xml = (entry: string) => run("unzip", ["-p", file, entry])
    const text = (si: string) => [...si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => m[1]).join("")
    const shared = [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => text(m[1]))
    const list = run("unzip", ["-Z1", file]).split("\n").filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    const codes = new Map<string, string>()
    for (const sheet of list) {
        for (const [, row] of xml(sheet).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
            const cells = [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attrs, body]) => {
                const v = /<v>([^<]*)<\/v>/.exec(body ?? "")?.[1] ?? ""
                return /t="s"/.test(attrs) ? shared[Number(v)] : /t="inlineStr"/.test(attrs) ? text(body ?? "") : v
            })
            if (/^\d{6}$/.test(cells[0] ?? "")) { codes.set(cells[0], cells.slice(1).filter(Boolean).join(" ")) }
        }
    }
    return codes
}

// ------------------------------------------------------------------ 3. Geometry

const psql = (sql: string): string => run("docker", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At", "-F", "\t"], sql)

/** Waits while another region's master build (kz-<region>-masters; the us build.mts too) is running. Two at once run out of memory on an 8 GiB VM. */
const OTHER_BUILD_WAIT_MS = 15_000
const OTHER_BUILD_WAIT_MAX_MS = 3 * 60 * 60 * 1000

/** If another container named kz-*-masters is running, waits until it ends (so builds run one at a time whichever region starts first). */
const waitForOtherBuilds = async () => {
    const started = Date.now()
    for (;;) {
        const others = run("docker", ["ps", "--format", "{{.Names}}"]).split("\n").filter(n => /^kz-[a-z0-9_]+-masters$/.test(n) && n !== CONTAINER)
        if (!others.length) { return }
        if (Date.now() - started > OTHER_BUILD_WAIT_MAX_MS) { fail(`another master build is still running: ${others.join(", ")}`) }
        log("waiting for", others.join(", "))
        await new Promise(r => setTimeout(r, OTHER_BUILD_WAIT_MS))
    }
}

const startPostgis = async () => {
    await waitForOtherBuilds()
    spawnSync("docker", ["rm", "-f", "-v", CONTAINER])
    run("docker", ["run", "-d", "--name", CONTAINER, "-e", "POSTGRES_PASSWORD=kz", "-v", `${CACHE}:/in:ro`, POSTGIS_IMAGE])
    for (let i = 0; ; i++) {
        // It restarts once after initdb, so wait until it answers twice in a row.
        const ok = spawnSync("docker", ["exec", CONTAINER, "pg_isready", "-U", "postgres", "-h", "127.0.0.1"]).status === 0
        if (ok && spawnSync("docker", ["exec", CONTAINER, "psql", "-U", "postgres", "-Atc", "SELECT 1"]).status === 0) { break }
        if (i > 120) { fail("PostGIS did not start") }
        await new Promise(r => setTimeout(r, 1000))
    }
    // alpine's shp2pgsql does not work without libintl.
    run("docker", ["exec", CONTAINER, "apk", "add", "--no-cache", "-q", "gettext-libs"])
    psql("CREATE EXTENSION IF NOT EXISTS postgis;")
    log("PostGIS", psql("SELECT postgis_full_version();").split(" PROJ")[0])
}

/** Unzips and loads the N03 zip (only the codes and shapes are used; JGD2011 lon/lat are treated as 4326). */
const loadN03 = async (n: typeof N03[number]) => {
    const zip = await download(n.url, path.basename(n.url), n.sha256)
    const dir = path.join(CACHE, `n03_${n.src}`)
    if (!existsSync(path.join(dir, n.shp))) { run("unzip", ["-o", "-q", zip, "-d", dir]) }
    log("load N03", n.src)
    const r = spawnSync("docker", ["exec", CONTAINER, "sh", "-c",
        `shp2pgsql -s 4326 -W ${n.encoding} -D /in/n03_${n.src}/${n.shp} n03_${n.src} | psql -q -U postgres -v ON_ERROR_STOP=1 >/dev/null`], { encoding: "utf8", maxBuffer: 1 << 26 })
    if (r.status !== 0) { fail(`shp2pgsql ${n.src}: ${r.stderr}`) }
}

/**
 * Regional windows (8 in the first pass, 3 regrouped in the second). Using all of Japan as one window ran out of memory on an 8 GiB VM.
 * The 2023 shapes (abolished wards) go in a separate window (coverage of a different time).
 */
const BLOCK1 = `CASE WHEN src <> '2026' THEN 'old' || substr(code, 1, 2)
    WHEN substr(code, 1, 2)::int = 1 THEN 'hokkaido' WHEN substr(code, 1, 2)::int <= 7 THEN 'tohoku' WHEN substr(code, 1, 2)::int <= 14 THEN 'kanto'
    WHEN substr(code, 1, 2)::int <= 23 THEN 'chubu' WHEN substr(code, 1, 2)::int <= 30 THEN 'kinki' WHEN substr(code, 1, 2)::int <= 35 THEN 'chugoku'
    WHEN substr(code, 1, 2)::int <= 39 THEN 'shikoku' ELSE 'kyushu' END`
const BLOCK2 = `CASE WHEN src <> '2026' THEN 'old' || substr(code, 1, 2)
    WHEN substr(code, 1, 2)::int = 1 THEN 'hokkaido' WHEN substr(code, 1, 2)::int <= 23 THEN 'east' ELSE 'west' END`

interface Shape { level: Level, code: string, src: string, bbox: [number, number, number, number], point: [number, number], geometry: string }

const buildShapes = async (wardCity: Map<string, string>, oldCodes: string[]): Promise<{ shapes: Shape[], report: Record<string, unknown> }> => {
    const copy = (table: string, rows: string[][]) => `COPY ${table} FROM stdin;\n${rows.map(r => r.join("\t")).join("\n")}\n\\.\n`
    psql(`CREATE TABLE ward_city (ward text, city text);\n${copy("ward_city", [...wardCity])}
        CREATE TABLE old_codes (code text);\n${copy("old_codes", oldCodes.map(c => [c]))}`)
    log("dump and drop small islands")
    psql(`
        CREATE TABLE parts AS
            SELECT src, code, (d).geom AS geom FROM (
                SELECT '2026' AS src, n03_007 AS code, ST_Dump(geom) AS d FROM n03_2026 WHERE n03_007 IS NOT NULL
                UNION ALL
                SELECT '2023', n03_007, ST_Dump(geom) FROM n03_2023 WHERE n03_007 IN (SELECT code FROM old_codes)
            ) s;
        ALTER TABLE parts ADD COLUMN area float8;
        UPDATE parts SET area = ST_Area(geom::geography);
        -- bbox は島を落とす前の範囲
        CREATE TABLE extents AS SELECT src, code, ST_XMin(e) AS x0, ST_YMin(e) AS y0, ST_XMax(e) AS x1, ST_YMax(e) AS y1
            FROM (SELECT src, code, ST_Extent(geom) AS e FROM parts GROUP BY src, code) x;
        CREATE TABLE units AS
            SELECT src, code, ST_Multi(ST_Collect(geom)) AS geom, count(*) AS n FROM (
                SELECT *, row_number() OVER (PARTITION BY src, code ORDER BY area DESC) AS rn FROM parts
            ) p WHERE rn = 1 OR area >= ${MIN_PART_M2} GROUP BY src, code;
    `)
    const invalidEdges = (col: string) => Number(psql(`SELECT count(*) FROM (SELECT ST_CoverageInvalidEdges(${col}) OVER (PARTITION BY src) AS e FROM units) x WHERE e IS NOT NULL;`))
    const before = invalidEdges("geom")
    log("coverage clean (1)", { invalidEdges: before })
    psql(`ALTER TABLE units ADD COLUMN g1 geometry, ADD COLUMN g2 geometry, ADD COLUMN gs geometry;
        UPDATE units u SET g1 = c.g FROM (SELECT src, code, ST_CoverageClean(geom) OVER (PARTITION BY ${BLOCK1}) AS g FROM units) c WHERE u.src = c.src AND u.code = c.code;`)
    const afterFirst = invalidEdges("g1")
    log("coverage clean (2)", { invalidEdges: afterFirst })
    psql(`UPDATE units u SET g2 = c.g FROM (SELECT src, code, ST_CoverageClean(g1) OVER (PARTITION BY ${BLOCK2}) AS g FROM units) c WHERE u.src = c.src AND u.code = c.code;`)
    const afterSecond = invalidEdges("g2")
    if (afterSecond > MAX_INVALID_EDGES) { fail(`invalid edges after cleaning: ${afterSecond} (> ${MAX_INVALID_EDGES})`) }
    log("coverage simplify", { invalidEdges: afterSecond })
    psql(`UPDATE units u SET gs = ST_Multi(ST_CollectionExtract(ST_SetSRID(c.g, 4326), 3))
            FROM (SELECT src, code, ST_CoverageSimplify(g2, ${TOLERANCE}) OVER (PARTITION BY src) AS g FROM units) c WHERE u.src = c.src AND u.code = c.code;
        CREATE INDEX ON units USING gist (gs);`)
    const empty = psql("SELECT string_agg(src || ':' || code, ', ') FROM units WHERE gs IS NULL OR ST_IsEmpty(gs);").trim()
    if (empty) { fail(`empty shapes after simplifying: ${empty}`) }
    // Overlaps between neighbors (only within the same time; 17 pairs, 0.0002 km2 in a trial run).
    const [pairs, overlapKm2] = psql(`SELECT count(*), coalesce(round((sum(a) / 1e6)::numeric, 4), 0) FROM (
            SELECT ST_Area(ST_CollectionExtract(ST_Intersection(a.gs, b.gs), 3)::geography) AS a
            FROM units a JOIN units b ON a.src = b.src AND a.code < b.code AND ST_Intersects(a.gs, b.gs)) x WHERE a > 0;`).trim().split("\t")
    // Shapes of wards and municipalities, and of designated cities and prefectures (the 2026 simplified shapes joined). Unassigned areas (prefecture + 000) go only into the prefecture shape.
    log("union designated cities and prefectures")
    const out = psql(`
        CREATE TABLE shapes AS
            SELECT CASE WHEN w.ward IS NOT NULL OR u.src <> '2026' AND u.code IN (SELECT ward FROM ward_city) THEN 'ward' ELSE 'municipality' END AS level,
                u.code, u.src, u.gs AS g, e.x0, e.y0, e.x1, e.y1
            FROM units u JOIN extents e USING (src, code) LEFT JOIN ward_city w ON u.src = '2026' AND w.ward = u.code
            WHERE u.code NOT LIKE '__000'
            UNION ALL
            SELECT 'municipality', w.city, '2026', ST_Multi(ST_CoverageUnion(u.gs)), min(e.x0), min(e.y0), max(e.x1), max(e.y1)
            FROM units u JOIN extents e USING (src, code) JOIN ward_city w ON w.ward = u.code WHERE u.src = '2026' GROUP BY w.city
            UNION ALL
            SELECT 'pref', substr(u.code, 1, 2), '2026', ST_Multi(ST_CoverageUnion(u.gs)), min(e.x0), min(e.y0), max(e.x1), max(e.y1)
            FROM units u JOIN extents e USING (src, code) WHERE u.src = '2026' GROUP BY substr(u.code, 1, 2);
        -- TWKB の 5 桁と同じ格子に載せる（丸めで潰れた部分を落とし、自己交差を出さない。US の 36d と同じ。隣どうしは同じ格子なので境界はずれない）
        UPDATE shapes SET g = ST_Multi(ST_CollectionExtract(ST_ReducePrecision(g, 0.00001), 3));
        SELECT level, code, src, round(x0::numeric, 5), round(y0::numeric, 5), round(x1::numeric, 5), round(y1::numeric, 5),
            round(ST_X(p)::numeric, 5), round(ST_Y(p)::numeric, 5), replace(encode(ST_AsTWKB(g, 5), 'base64'), E'\\n', '')
        FROM (SELECT *, ST_PointOnSurface(g) AS p FROM shapes) s ORDER BY level, code, src;`)
    // Rounding to 5 TWKB digits turns thin parts into rings with too few points or self-intersections (Wakasa Town and Fukui Prefecture; 16 cases in US counties too). They were snapped to a 5-digit grid above, so stop if any remain.
    const invalid = psql("SELECT string_agg(level || ':' || code, ', ') FROM shapes WHERE NOT ST_IsValid(ST_GeomFromTWKB(ST_AsTWKB(g, 5)));").trim()
    if (invalid) { fail(`invalid shapes after rounding to 5 digits: ${invalid}`) }
    const shapes = out.trim().split("\n").map(line => {
        const [level, code, src, x0, y0, x1, y1, px, py, geometry] = line.split("\t")
        return { level: level as Level, code, src, bbox: [x0, y0, x1, y1].map(Number) as Shape["bbox"], point: [Number(px), Number(py)] as Shape["point"], geometry }
    })
    const stats = psql(`SELECT count(*), sum(ST_NPoints(gs)) FROM units;`).trim().split("\t").map(Number)
    return {
        shapes,
        report: { units: stats[0], points: stats[1], invalidEdges: { before, afterFirst, afterSecond }, overlap: { pairs: Number(pairs), km2: Number(overlapKm2) } },
    }
}

// ------------------------------------------------------------------ Main

const versions = await loadLod()
const rows = buildRows(versions)
const today = new Date().toISOString().slice(0, 10)
log("LOD rows", Object.fromEntries((["pref", "municipality", "ward"] as Level[]).map(l => [l, rows.filter(r => r.level === l).length])))

// 2. The Ministry's current list, and the LOD as of today (6 digits)
const soumu = soumuCodes(await download(SOUMU_URL, path.basename(SOUMU_URL)))
const lodToday = new Map(rows.filter(r => validAt(r, today)).map(r => [r.extra?.lg_code ?? `${r.code}?`, r]))
const missing = [...soumu.keys()].filter(c => !lodToday.has(c))
const extra = [...lodToday.keys()].filter(c => !soumu.has(c))
if (missing.length || extra.length) {
    fail(`the MIC list and LOD (as of ${today}) differ: only in the MIC list ${missing.map(c => `${c} ${soumu.get(c)}`).join(", ") || "-"}; only in LOD ${extra.join(", ") || "-"}`)
}
log("MIC list matches LOD", soumu.size)

// 3. Geometry, attached to the edition valid at the time of N03
mkdirSync(CACHE, { recursive: true })
await startPostgis()
let report: Record<string, unknown> = {}
try {
    for (const n of N03) { await loadN03(n) }
    const n03Codes = (src: string) => new Set(psql(`SELECT DISTINCT n03_007 FROM n03_${src} WHERE n03_007 IS NOT NULL;`).trim().split("\n"))
    const codes2026 = n03Codes("2026")
    const codes2023 = n03Codes("2023")
    const at2026 = rows.filter(r => validAt(r, N03[0].date) && r.level !== "pref")
    const at2023 = rows.filter(r => validAt(r, N03[1].date) && r.level !== "pref")
    // Municipalities and wards that exist in 2023 but not in 2026 (e.g. old wards of Hamamatsu City, reorganized in 2024).
    // Designated cities themselves are excluded (their shape is the union of wards; the 2023 edition had an unassigned area of Okayama Prefecture with 33100, the Okayama City code).
    const oldCodes = [...new Set(at2023.filter(r => !codes2026.has(r.code) && codes2023.has(r.code) && r.extra?.kind !== "designated_city").map(r => r.code))].sort()
    // Codes in N03 not in the LOD (besides unassigned areas) and LOD municipalities not in N03 (a designated city itself is the union of wards).
    const lodAt2026 = new Set(at2026.map(r => r.code))
    const notInLod = [...codes2026].filter(c => !lodAt2026.has(c) && !c.endsWith("000"))
    const wardCity = new Map(at2026.filter(r => r.level === "ward").map(r => [r.code, r.parent!]))
    const noShape = at2026.filter(r => !codes2026.has(r.code) && ![...wardCity.values()].includes(r.code)).map(r => r.code)
    if (notInLod.length || noShape.length) { fail(`N03 2026 and LOD differ: only in N03 ${notInLod.join(", ") || "-"}; no shape for ${noShape.join(", ") || "-"}`) }
    log("old codes from N03 2023", oldCodes.join(", ") || "-")
    // Parents of 2023 wards (to judge them as wards).
    for (const r of at2023.filter(r => r.level === "ward" && oldCodes.includes(r.code))) { wardCity.set(r.code, r.parent!) }
    const built = await buildShapes(wardCity, oldCodes)
    report = built.report
    const dateOf = Object.fromEntries(N03.map(n => [n.src, n.date]))
    let attached = 0
    for (const s of built.shapes) {
        const target = rows.find(r => r.level === s.level && r.code === s.code && validAt(r, dateOf[s.src]))
        if (!target) { fail(`no LOD version for the shape ${s.level} ${s.code} at ${dateOf[s.src]}`) }
        Object.assign(target!, { bbox: s.bbox, point: s.point, geometry: s.geometry })
        attached++
    }
    report.shapes = attached
} finally {
    if (!KEEP) { spawnSync("docker", ["rm", "-f", "-v", CONTAINER]) }
}

// Output
mkdirSync(path.dirname(OUT_JSONL), { recursive: true })
const KEY_ORDER = ["level", "code", "parent", "name", "validFrom", "validTo", "bbox", "point", "geometry", "extra"] as const
writeFileSync(OUT_JSONL, rows.map(r => JSON.stringify(Object.fromEntries(KEY_ORDER.filter(k => r[k] !== undefined).map(k => [k, r[k]])))).join("\n") + "\n")
const prefs = rows.filter(r => r.level === "pref" && validAt(r, today))
if (prefs.length !== 47) { fail(`prefectures as of ${today}: ${prefs.length}`) }
const asOf = [...rows.flatMap(r => [r.validFrom, r.validTo]), ...N03.map(n => n.date)].filter((d): d is string => !!d && d <= today).sort().at(-1)!
writeFileSync(OUT_GEN, `// Generated by tools/masters/build.mts from the region master (data/masters/jp_area.jsonl). Do not edit by hand.

/** As-of date of the region master jp.area (the later of the last change in the Statistics LOD and the N03 edition) */
export const JP_AREA_AS_OF = ${JSON.stringify(asOf)}

/** Prefectures in JIS X 0401 order (the position gives the code; used for the start of addresses and for file names) */
export const PREFECTURES = [
${prefs.map(p => `    ${JSON.stringify(p.name.ja_JP)},`).join("\n")}
] as const
`)
log("wrote", path.relative(PACK_DIR, OUT_JSONL), `${rows.length} rows`, path.relative(PACK_DIR, OUT_GEN), { asOf, ...report })
