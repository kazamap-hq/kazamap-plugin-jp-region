// Basic Map Information (Kiban Chizu Joho) of the Geospatial Information Authority of Japan (GSI): GML in JPGIS 2.1.
// Registered as format readers (jp.fgd, jp.fgd_dem; FGD_READERS below). Unzipping and child processes are done by the core (api source.ts, grid_raster.ts), which calls the readers.
// Must not depend on Node APIs.
//
// Vector data (basic items) is read with the GDAL GML driver, but as is it mistakes gml:Curve and similar for features (attributes of features such as BldA vanish
// and there is no geometry). Before reading, the file is scanned to build a GDAL schema (.gfs), which is placed next to it under the same name
// (GDAL + a kazamap-generated .gfs; replacing it with a Rust parser is a candidate once kazamap-engine exists).
// The attribute list is not hand-written but built from the elements found in the file (so attributes added or removed between spec versions are not lost).
// Coordinates are in lat/lon order, and srsName is a custom name such as "fguuid:jgd2011.bl". Specifying an EPSG SRS in the .gfs makes GDAL fix the axis order.
//
// DEM (digital elevation model) is a grid in gml:tupleList, which GDAL cannot read. ParseFgdDem turns it into a value array, and the server (raster.ts) writes it in a form
// GDAL can read (EHdr) and makes a COG like other rasters.
//
// Downloaded files are zips (a zip may contain more zips). File names are "FG-GML-<mesh>-<class>-<date>-<serial>.xml|zip"
// (class is BldA, RdEdg, DEM5A, ...), so the class is decided from the file name before unzipping.
// But per-item and all-item zips are "FG-GML-<mesh>-<item number or ALL>-<date>.zip" and the classes inside cannot be told from the name (FgdPackOfName).
// The "download all" zip contains these as they are (confirmed with real downloads).

import type { LocalizedText, RasterReaderDef, ReaderGridHeader, TableReaderDef } from "kazamap-plugin-api"

/** XML namespace of Basic Map Information GML (used to detect the file). */
export const FGD_NAMESPACE = "http://fgd.gsi.go.jp/spec/2008/FGD_GMLSchema"

/** Basic item classes (element name -> name). Used for the options on screen. Unlisted classes can still be read. */
export const FGD_CLASSES: Record<string, string> = {
    GCP: "測量の基準点",
    ElevPt: "標高点",
    Cntr: "等高線",
    AdmArea: "行政区画",
    AdmBdry: "行政区画界線",
    AdmPt: "行政区画代表点",
    CommBdry: "町字界線",
    CommPt: "町字の代表点",
    SBArea: "街区域",
    SBBdry: "街区界線",
    SBAPt: "街区の代表点",
    WA: "水域",
    WL: "水涯線",
    WStrA: "水部構造物面",
    WStrL: "水部構造物線",
    Cstline: "海岸線",
    RdArea: "道路域",
    RdASL: "道路域分割線",
    RdEdg: "道路縁",
    RdCompt: "道路構成線",
    RailCL: "軌道の中心線",
    BldA: "建築物",
    BldL: "建築物の外周線",
}

/** Display of a class (e.g. "Buildings (BldA)"; an unknown class shows only the element name). */
export const FgdClassLabel = (name: string) => FGD_CLASSES[name] ? `${FGD_CLASSES[name]}（${name}）` : name

/**
 * Per-item or all-item zip ("FG-GML-533975-11-20251001.zip", "FG-GML-533975-ALL-20251001.zip") -> item number ("11", "ALL"). null otherwise.
 * Items of the download service are numbered (01 survey control points ... 11 building outlines ... 13 city blocks), and one item holds several classes (11 has BldA and BldL).
 * The GML inside is named with an alphabetic class name (FG-GML-533975-BldA-20251001-0001.xml), so the class is decided by opening it (there is no number -> class table).
 * The "download all" zip ("20261008090542463-001.zip") contains zips with this name as they are.
 */
export const FgdPackOfName = (name: string): string | null => {
    const base = name.split("/").pop() ?? ""
    const m = /^FG-GML-\d+-(\d{2}|ALL)-\d{8}\.zip$/i.exec(base)
    return m ? m[1].toUpperCase() : null
}

/** File name (a path inside a zip is fine) -> class. null if it is not a Basic Map Information name (an item zip (FgdPackOfName) also gives null). */
export const FgdClassOfName = (name: string): string | null => {
    const base = name.split("/").pop() ?? ""
    const m = /^FG-GML-[0-9-]+-([A-Za-z][A-Za-z0-9]*)-\d{8}(?:-\d+)?\.(xml|zip)$/i.exec(base)
    if (!m || FgdPackOfName(base) !== null) { return null }
    // DEM has upper case (DEM5A) and lower case (dem10b of the 2016 edition, 10 m) depending on the era, so unify to upper case.
    return IsFgdDemClass(m[1]) ? m[1].toUpperCase() : m[1]
}

/** Whether this is a DEM class (DEM5A, DEM10B, ...). */
export const IsFgdDemClass = (name: string) => /^DEM\d+[A-Z]?$/i.test(name)

/** Whether the list of paths inside a zip is Basic Map Information (has FG-GML named files or zips, or item zips). */
export const IsFgdArchive = (paths: string[]) => paths.some(p => FgdClassOfName(p) !== null || FgdPackOfName(p) !== null)

/** Vector classes in a zip (in name order; DEM excluded). */
export const FgdVectorClasses = (paths: string[]) =>
    [...new Set(paths.map(FgdClassOfName).filter((c): c is string => c !== null && !IsFgdDemClass(c)))].sort()

/** DEM classes in a zip. */
export const FgdDemClasses = (paths: string[]) =>
    [...new Set(paths.map(FgdClassOfName).filter((c): c is string => c !== null && IsFgdDemClass(c)))].sort()

/** Whether the leading text is Basic Map Information GML. */
export const IsFgdXml = (head: string) => head.includes(FGD_NAMESPACE) && /<Dataset[\s>]/.test(head)

/**
 * srsName -> SRID (lat/lon of JGD2024 / JGD2011 / JGD2000; null if unknown).
 * Lat/lon of JGD2024 (fguuid:jgd2024.bl in the 2025 edition) are the same values as JGD2011 (GSI revised only the elevation results; lat/lon and plane rectangular
 * coordinates are "JGD2011 = JGD2024"). The 2D EPSG stays 6668 and only the name changed to JGD2024.
 */
export const FgdSridOf = (srsName: string | null | undefined): number | null => {
    if (!srsName) { return null }
    if (/jgd20(11|24)\.bl/i.test(srsName)) { return 6668 }
    if (/jgd2000\.bl/i.test(srsName)) { return 4612 }
    return null
}

/** GML geometry element -> .gfs type. */
const GEOMETRY_TYPES: Record<string, string> = {
    "gml:Point": "Point",
    "gml:Curve": "LineString",
    "gml:LineString": "LineString",
    "gml:Surface": "Polygon",
    "gml:Polygon": "Polygon",
}

interface ClassScan {
    /** Attributes (in order of appearance). One with a timePosition child is read as "name|timePosition". */
    properties: Map<string, string>
    geometry: { name: string, type: string } | null
    srsName: string | null
}

export interface FgdScan {
    /** Attributes and geometry per feature class (element name). */
    classes: Map<string, ClassScan>
}

// Raw "<" cannot appear in an attribute (XML rule). Using [^<>] keeps scanning from becoming quadratic in the input when unclosed tags follow.
const TAG = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s[^<>]*?)?)(\/?)>/g
const SRS_NAME = /\ssrsName="([^"]*)"/

/**
 * Scans GML and collects feature classes, attributes and geometry (values are not read).
 * Depth 0 is Dataset, 1 is a feature (gml:description and gml:name excluded), 2 is an attribute, 3 is geometry or timePosition.
 */
export const ScanFgdXml = (xml: string): FgdScan => {
    const classes = new Map<string, ClassScan>()
    let depth = 0
    let feature: ClassScan | null = null
    let property: string | null = null
    let propertyHasChild = false
    TAG.lastIndex = 0
    for (let m = TAG.exec(xml); m; m = TAG.exec(xml)) {
        const [, close, name, attrs, selfClose] = m
        if (close) {
            depth--
            if (depth === 2 && property && feature && !propertyHasChild && !feature.properties.has(property)) {
                feature.properties.set(property, property)
            }
            if (depth === 2) { property = null }
            if (depth === 1) { feature = null }
            continue
        }
        if (depth === 1 && name !== "description" && !name.startsWith("gml:")) {
            const scan = classes.get(name) ?? { properties: new Map(), geometry: null, srsName: null }
            classes.set(name, scan)
            feature = scan
        } else if (depth === 2 && feature) {
            if (selfClose) {
                // Empty attribute (e.g. <lfSpanTo/>).
                if (!feature.properties.has(name)) { feature.properties.set(name, name) }
                continue
            }
            property = name
            propertyHasChild = false
        } else if (depth === 3 && feature && property) {
            propertyHasChild = true
            const geom = GEOMETRY_TYPES[name]
            if (geom) {
                feature.geometry ??= { name: property, type: geom }
                feature.srsName ??= SRS_NAME.exec(attrs)?.[1] ?? null
            } else if (name === "gml:timePosition" && !feature.properties.has(property)) {
                feature.properties.set(property, `${property}|timePosition`)
            }
        }
        if (!selfClose) { depth++ }
    }
    return { classes }
}

const xmlText = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/**
 * Scan result -> GDAL .gfs (placed next to the GML file under the same name). All attributes are strings (so leading 0s of codes are kept;
 * types are decided by the Plan's columns). If the SRS is known it is given as EPSG (GDAL then turns lat/lon into lon/lat).
 */
export const FgdGfs = (scan: FgdScan): string => {
    const classes = [...scan.classes.entries()].map(([name, c]) => {
        const srid = FgdSridOf(c.srsName)
        return [
            "  <GMLFeatureClass>",
            `    <Name>${xmlText(name)}</Name>`,
            `    <ElementPath>${xmlText(name)}</ElementPath>`,
            ...(c.geometry ? [
                `    <GeomPropertyDefn><Name>${xmlText(c.geometry.name)}</Name><ElementPath>${xmlText(c.geometry.name)}</ElementPath><Type>${c.geometry.type}</Type></GeomPropertyDefn>`,
            ] : []),
            ...(srid ? [`    <SRSName>EPSG:${srid}</SRSName>`] : []),
            ...[...c.properties.entries()].map(([prop, elementPath]) =>
                `    <PropertyDefn><Name>${xmlText(prop)}</Name><ElementPath>${xmlText(elementPath)}</ElementPath><Type>String</Type></PropertyDefn>`),
            "  </GMLFeatureClass>",
        ].join("\n")
    })
    return `<GMLFeatureClassList>\n${classes.join("\n")}\n</GMLFeatureClassList>\n`
}

// ------------------------------------------------------------------ DEM

/** Where the DEM has no value (no data, out of range). */
export const FGD_DEM_NODATA = -9999

/** Default DEM class preference (finer ones and laser survey first). */
const FGD_DEM_PREFERENCE = ["DEM1A", "DEM5A", "DEM5B", "DEM5C", "DEM10A", "DEM10B"]

/** Default DEM class among those in a zip (in FGD_DEM_PREFERENCE order; otherwise the first by name). */
export const DefaultFgdDemClass = (classes: string[]): string | null =>
    FGD_DEM_PREFERENCE.find(c => classes.some(x => x.toUpperCase() === c)) ?? [...classes].sort()[0] ?? null

/** Columns (longitude direction), rows (latitude direction) and extent (degrees). */
export type FgdDemHeader = ReaderGridHeader

export interface FgdDem extends FgdDemHeader {
    /** Row by row from the north-west (+x-y). Missing values are FGD_DEM_NODATA. */
    values: Float32Array
}

export class FgdDemError extends Error {}

/** Maximum pixel count of one mesh (real data is at most about 1125 x 750; keeps a crafted header from making us allocate a huge array). */
const FGD_DEM_MESH_MAX_CELLS = 10_000_000

// DEM GML is read once from the front with indexOf (a regex like `<tag ...>[\s\S]*?</tag>` becomes quadratic when unclosed opening tags follow).
// On the server it is read in the api process, so a crafted file could stall the whole api.

/** The attribute part of the first opening tag (`<tag>`, `<tag attrs>` or `<tag/>`) and the position right after the tag. null if none. */
const startTag = (xml: string, tag: string, from = 0): { attrs: string, end: number } | null => {
    const open = `<${tag}`
    for (let i = xml.indexOf(open, from); i >= 0; i = xml.indexOf(open, i + 1)) {
        const next = xml.charAt(i + open.length)
        if (next !== ">" && next !== "/" && !/\s/.test(next)) { continue }
        const close = xml.indexOf(">", i + open.length)
        if (close < 0) { return null }
        return { attrs: xml.slice(i + open.length, close), end: close + 1 }
    }
    return null
}

/** The attribute part and contents (up to the closing tag) of the first element. null if none. */
const element = (xml: string, tag: string): { attrs: string, body: string } | null => {
    const start = startTag(xml, tag)
    if (!start) { return null }
    const close = xml.indexOf(`</${tag}>`, start.end)
    return close < 0 ? null : { attrs: start.attrs, body: xml.slice(start.end, close) }
}

const tagText = (xml: string, tag: string) => element(xml, tag)?.body.trim() ?? null
const numbers = (s: string | null) => (s ?? "").split(/\s+/).filter(t => t !== "").map(t => Number(t))

/**
 * Reads DEM GML (one mesh). The extent is gml:Envelope (lat lon order), the grid is gml:GridEnvelope (low / high are 0-based indexes),
 * values are "type,elevation" pairs in gml:tupleList (from the north-west in +x-y order; there are no values before gml:startPoint or after the last one).
 * An elevation of -9999 (no data, sea level, etc.) is treated as no value.
 */
export const ParseFgdDem = (xml: string): FgdDem => {
    const { cols, rows, west, south, east, north, srid } = ParseFgdDemHeader(xml)
    const order = /\sorder="([^"]*)"/.exec(startTag(xml, "gml:sequenceRule")?.attrs ?? "")?.[1] ?? "+x-y"
    if (order !== "+x-y") { throw new FgdDemError(`unsupported sequence rule: ${order}`) }
    const [sx, sy] = numbers(tagText(xml, "gml:startPoint"))
    const start = (Number.isFinite(sy) ? sy : 0) * cols + (Number.isFinite(sx) ? sx : 0)
    const tuples = tagText(xml, "gml:tupleList")
    const values = new Float32Array(cols * rows).fill(FGD_DEM_NODATA)
    let i = start
    for (const line of (tuples ?? "").split(/\r?\n/)) {
        const comma = line.indexOf(",")
        if (comma < 0) { continue }
        if (i >= values.length) { break }
        const v = Number(line.slice(comma + 1))
        values[i++] = Number.isFinite(v) && v > FGD_DEM_NODATA ? v : FGD_DEM_NODATA
    }
    return { cols, rows, west, south, east, north, srid, values }
}

/** Reads only the DEM extent and grid (values are not read). */
export const ParseFgdDemHeader = (xml: string): FgdDemHeader => {
    const envelope = element(xml, "gml:Envelope")
    if (!envelope) { throw new FgdDemError("gml:Envelope not found") }
    const srid = FgdSridOf(/srsName="([^"]*)"/.exec(envelope.attrs)?.[1])
    const [south, west] = numbers(tagText(envelope.body, "gml:lowerCorner"))
    const [north, east] = numbers(tagText(envelope.body, "gml:upperCorner"))
    const low = numbers(tagText(xml, "gml:low"))
    const high = numbers(tagText(xml, "gml:high"))
    const cols = high[0] - low[0] + 1
    const rows = high[1] - low[1] + 1
    if (![south, west, north, east, cols, rows].every(Number.isFinite) || cols <= 0 || rows <= 0 || cols * rows > FGD_DEM_MESH_MAX_CELLS || east <= west || north <= south) {
        throw new FgdDemError("invalid grid")
    }
    return { cols, rows, west, south, east, north, srid }
}

// ------------------------------------------------------------------ Format readers

const FGD_LABEL: LocalizedText = { ja_JP: "基盤地図情報（GML）", en_US: "Fundamental Geospatial Data (GML)" }
const FGD_DEM_LABEL: LocalizedText = { ja_JP: "基盤地図情報の数値標高モデル（DEM）", en_US: "Fundamental Geospatial Data DEM" }

/** Basic items (vector). A zip with only DEM also counts as this format (the core hands it to the raster reader). */
export const FGD_READER: TableReaderDef = {
    id: "jp.fgd",
    aliases: ["fgd"],
    kind: "table",
    label: FGD_LABEL,
    extensions: [".xml"],
    detectHead: IsFgdXml,
    detectArchive: IsFgdArchive,
    classOfName: name => { const c = FgdClassOfName(name); return c !== null && !IsFgdDemClass(c) ? c : null },
    classLabel: cls => FgdClassLabel(cls),
    isBundle: name => FgdPackOfName(name) !== null,
    // Coordinates are in lat/lon order (GDAL fixes it when the .gfs gives an EPSG). gml:id is not made a column.
    gdal: { drivers: ["GML"], openOptions: ["SWAP_COORDINATES=YES", "EXPOSE_GML_ID=NO"] },
    scan: text => {
        const scan = ScanFgdXml(text)
        return { classes: [...scan.classes.keys()], sidecar: scan.classes.size > 0 ? { extension: ".gfs", content: FgdGfs(scan) } : null }
    },
    // Downloaded zips are mostly PackDLMap.zip, so the table name comes from the class, not the zip name (importing each class from the same zip does not collide).
    tableName: cls => `fgd_${cls.toLowerCase()}`.slice(0, 50),
}

/** Digital elevation model (DEM). Reads the GML grid; the core lays the meshes into one image and makes a COG. */
export const FGD_DEM_READER: RasterReaderDef = {
    id: "jp.fgd_dem",
    aliases: ["fgd_dem"],
    kind: "raster",
    label: FGD_DEM_LABEL,
    extensions: [".xml"],
    detectHead: head => IsFgdXml(head) && /<DEM[\s>]/.test(head),
    detectArchive: paths => FgdDemClasses(paths).length > 0,
    classOfName: name => { const c = FgdClassOfName(name); return c !== null && IsFgdDemClass(c) ? c : null },
    classLabel: cls => cls,
    defaultClass: DefaultFgdDemClass,
    nodata: FGD_DEM_NODATA,
    parseHeader: ParseFgdDemHeader,
    parse: ParseFgdDem,
}
