// Builds basemap styles for overlaying geometry (pale, dark, blank basemap and its dark version) from std.json of the optimized vector tiles of the Geospatial Information Authority of Japan (GSI).
// The output goes into data/styles/ and is committed to git (builds do not fetch from outside every time; it is copied to the web UI's static files separately).
//
//   cd api && npx tsx ../plugins/all_jp/jp/tools/styles/build.mts
//
// Needs: the network (GitHub raw). No npm dependencies (Node standard library only).
//
// How it works:
// 1. The input std.json (GSI) and the Natural Earth land are pinned by commit and sha256 (same idea as data/fonts.json). It stops if they change.
// 2. Layers of std.json are sorted by LAYER_RULES (dropped, or kept and put in a category). It stops if any layer matches no rule (to notice GSI updates).
// 3. Kept layers use filter, width, dash and zoom range as they are, and only the colors are replaced with palette colors (pale and dark differ only in the palette).
//    The opacity of the original color is multiplied and kept (transparent stays transparent, e.g. semi-transparent tunnels). Symbols (sprites) are not used (icon-* is removed).
// 4. Below z4 there are no GSI tiles, so the Natural Earth 1:50m land is laid underneath. It is removed at z5 to 6, where the GSI land takes over.
// 5. The blank basemap drops categories with no palette color (rivers, roads, railways, buildings), shows only prefecture, municipality and town block names as labels (in this order, with smaller text),
//    and draws prefecture boundaries solid and municipality boundaries dotted.

import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.resolve(HERE, "../../data/styles")

// ------------------------------------------------------------------ Input

/** The optimized vector tiles of GSI (trial release; https://github.com/gsi-cyberjapan/optimal_bvmap), in the style of the standard map. */
const STD = {
    url: "https://raw.githubusercontent.com/gsi-cyberjapan/optimal_bvmap/c0e37e155f7773a2940fb1c2ad3da01cc6a29c90/style/std.json",
    sha256: "1292fb5d943672d5000267fccbc088175be737ee0d6b7ffa259f7f2366dd9fdb",
}
/** Natural Earth (public domain) 1:50m land. A commit after v5.1.2. */
const NE_LAND = {
    url: "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_50m_land.geojson",
    sha256: "e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b",
}
/** Where the files of data/styles are served, as seen from the style (the web UI's static files). */
const SERVED_AT = "/basemaps/jp/"
const NE_FILE = "ne_50m_land.geojson"
/** Digits of Natural Earth coordinates (3 decimals = about 100 m; enough for 1:50m). */
const NE_DIGITS = 3

// ------------------------------------------------------------------ Layer sorting

type Category = "land" | "water" | "shore" | "river" | "boundary" | "road" | "rail" | "building" | "building_line" | "label"

/**
 * Layer id of std.json -> dropped (null) or kept (category). The first rule that matches wins.
 * Since this is for overlaying, fine details are dropped: road and railway casings (kukuri), symbols and contour lines.
 * From z17, as in std.json, roads are drawn with road edges and medians and railways with the track centerline (road centerlines and railway centerlines remain only for thin roads without road edges at z17).
 */
const LAYER_RULES: readonly (readonly [RegExp, Category | null])[] = [
    // Casings, JR flagpole shapes, dashed and stair roads, underground and tunnel interiors.
    [/ククリ|旗竿|破線|階段|地下トンネル|トンネル内/, null],
    [/^(等高線|等深線|地形表記|水部|特定地区界|構造物|送電線)/, null],
    [/^軌道の中心線トンネル$/, null],
    [/^河川中心線(人工水路地下|枯れ川部)$/, null],
    // Labels that are only symbols (waterfalls, historic sites) and road numbers (shield symbols).
    [/^注記(シンボル付き重なり|道路番号)$/, null],

    [/^行政区画$/, "land"],
    [/^水域$/, "water"],
    [/^(海岸線|水涯線)$/, "shore"],
    [/^河川中心線$/, "river"],
    [/^行政区画界線/, "boundary"],
    [/^道路中心線(ZL4-10(国道|高速)|色\d|色橋\d)$|^道路縁$|^道路構成線分離帯$/, "road"],
    [/^鉄道中心線(ZL4-10|\d|橋\d)$|^軌道の中心線$/, "rail"],
    [/^建築物\d$/, "building"],
    [/^建築物の外周線\d$/, "building_line"],
    [/^注記(シンボル付き|シンボルなし[縦横])ソート順100(以上|未満)$|^注記角度付き線$/, "label"],
]

/** Minimum zoom per category (only those to raise above std.json). Buildings only when zoomed in. */
const MINZOOM: Partial<Record<Category, number>> = { building: 14, building_line: 14 }

/** Label category codes (vt_code) that are not shown. Elevation point values never; small municipalities and islands only when zoomed out (only place names and major things). */
const LABEL_HIDDEN = [7101, 7102, 7201]
const LABEL_HIDDEN_BELOW: readonly (readonly [number, readonly number[]])[] = [[7, [1303, 352]]]

/**
 * Label category codes shown on the blank basemap, in tiers. Text gets smaller in the order prefecture > municipality > town block.
 * 140 prefecture names (z6 to 10); 1301 to 1303 major cities (up to z7); 1401 to 1403 prefectural offices, city halls and towns/villages (z8 to 10); 110 municipality names (z11 and up); 130 county names (z11 and up);
 * 210 town block names (z13 and up); 220 koaza and others. Which zoom each is in was checked on the optimal_bvmap tiles.
 */
const BLANK_LABEL_TIERS = {
    pref: [140],
    city: [110, 130, 1301, 1302, 1303, 1401, 1402, 1403],
    town: [210, 220],
}
const BLANK_LABELS = Object.values(BLANK_LABEL_TIERS).flat()
/**
 * Text size per tier ([zoom, prefecture, municipality, town block] in px; linear in between). Prefecture names at z8 to 10 are in the tiles as lines (LineString) of the text width,
 * and text larger than the line cannot be placed and disappears (line-center). 15 px fits in a z8 tile (checked in dev). Whether it fits is judged by the size at z18 (MapLibre
 * textMaxSize), so it is lowered to 15 px from z11, where there are no prefecture names.
 */
const BLANK_LABEL_SIZE: Expr = ["interpolate", ["linear"], ["zoom"], ...([[6, 13, 11, 10], [8, 14, 11.5, 10], [10, 17, 12, 10], [11, 15, 12.5, 10.5], [16, 15, 16, 13]] as const).flatMap(([z, pref, city, town]) =>
    [z, ["match", ["get", "vt_code"], BLANK_LABEL_TIERS.pref, pref, BLANK_LABEL_TIERS.city, city, town]])]

/** Water category codes that std.json does not fill up to z10 (such as river polygons). */
const WATER_THIN = [5201, 5202, 5203, 5211, 5212, 5290]

// ------------------------------------------------------------------ Palette

/**
 * Colors of one category. Plain if the original color is grayish, accent if it has saturation (bluish ones are water if water is set).
 * For roads, national roads, prefectural roads and expressways (originally red, yellow, green) are accent, and other roads (white, gray) are plain.
 */
type Tone = { plain: string, accent?: string, water?: string }

type Palette = {
    /** Sea (background below z8) and land (from z8; GSI land polygons exist only below z8). */
    sea: string
    land: string
    /** Categories with no color are dropped (blank basemap). */
    tones: Partial<Record<Exclude<Category, "land">, Tone>>
    /** Label halo. */
    halo: string
    /** Label category codes to show (if absent, all except LABEL_HIDDEN). */
    labels?: readonly number[]
    /**
     * Label text size (if absent, std.json as is). Category codes in first are placed first on collisions (symbol-sort-key smallest).
     * Prefecture names at z8 to 10 are in the line label (LINE_LABEL), and in collisions across layers the upper layer wins, so that layer is moved to the top.
     */
    labelSize?: { size: Expr, first: readonly number[] }
    /** Boundary color, width and dash for prefecture boundaries (strong) and municipality boundaries (weak; solid if no dash). If absent, only colors are replaced and the dashes of std.json stay. */
    boundaries?: Record<"strong" | "weak", { color: string, width: Expr, dash?: number[] }>
    /**
     * Draws a line in the coastline color on the edge of water polygons. Coastlines (Cstline) exist only at z7 and below and from z14, and the coast in between is only the edge of water polygons,
     * so when sea and land colors are close the shape is lost (blank basemap).
     */
    waterEdge?: { width: Expr }
}

/** Same widths for the blank basemap (light and dark): prefecture boundaries (strong), municipality boundaries (weak) and water edges. */
const BLANK_WIDTH = {
    strong: ["interpolate", ["linear"], ["zoom"], 5, 1, 8, 1.5, 12, 2.5],
    weak: ["interpolate", ["linear"], ["zoom"], 11, 1, 16, 1.5],
    waterEdge: ["interpolate", ["linear"], ["zoom"], 8, 0.8, 14, 1.2],
}

/** Dash of municipality boundaries (solid and gap lengths in units of line width; prefecture boundaries stay solid). */
const BLANK_DASH = [3, 2]

const PALETTES: Record<"pale" | "dark" | "blank" | "blank_dark", { name: string, palette: Palette }> = {
    pale: {
        name: "地理院ベクトル（淡色）",
        palette: {
            sea: "#dbe3ea",
            land: "#f5f5f3",
            tones: {
                water: { plain: "#dbe3ea" },
                shore: { plain: "#bccad6" },
                river: { plain: "#c9d6e1" },
                boundary: { plain: "#b9b1c6" },
                road: { plain: "#e3e3e1", accent: "#cbcbc7" },
                rail: { plain: "#cfcfcd" },
                building: { plain: "#e9e8e4" },
                building_line: { plain: "#dbdad5" },
                label: { plain: "#8c8c8c", water: "#8aa0b4" },
            },
            halo: "#f5f5f3",
        },
    },
    dark: {
        name: "地理院ベクトル（ダーク）",
        palette: {
            sea: "#16191d",
            land: "#212327",
            tones: {
                water: { plain: "#16191d" },
                shore: { plain: "#2f363e" },
                river: { plain: "#252b32" },
                boundary: { plain: "#4e4859" },
                road: { plain: "#2e3034", accent: "#3b3e43" },
                rail: { plain: "#46494e" },
                building: { plain: "#2a2c30" },
                building_line: { plain: "#333539" },
                label: { plain: "#8d9197", water: "#6e8396" },
            },
            halo: "#212327",
        },
    },
    blank: {
        // Land and water, coastline, prefecture and municipality boundaries, and only prefecture and municipality names (print background; municipality boundaries exist in the tiles only from z11).
        name: "地理院ベクトル（白地図）",
        palette: {
            sea: "#e8eef3",
            land: "#ffffff",
            tones: {
                water: { plain: "#e8eef3" },
                shore: { plain: "#5f6e7a" },
                boundary: { plain: "#737373" },
                label: { plain: "#6e6e6e" },
            },
            halo: "#ffffff",
            labels: BLANK_LABELS,
            labelSize: { size: BLANK_LABEL_SIZE, first: BLANK_LABEL_TIERS.pref },
            boundaries: {
                strong: { color: "#737373", width: BLANK_WIDTH.strong },
                weak: { color: "#808080", width: BLANK_WIDTH.weak, dash: BLANK_DASH },
            },
            waterEdge: { width: BLANK_WIDTH.waterEdge },
        },
    },
    blank_dark: {
        // Dark version of the blank basemap: draws the same things as blank, only the colors are inverted.
        name: "地理院ベクトル（白地図・ダーク）",
        palette: {
            sea: "#14181c",
            land: "#202226",
            tones: {
                water: { plain: "#14181c" },
                shore: { plain: "#8796a3" },
                boundary: { plain: "#9a9a9a" },
                label: { plain: "#a3a3a3" },
            },
            halo: "#202226",
            labels: BLANK_LABELS,
            labelSize: { size: BLANK_LABEL_SIZE, first: BLANK_LABEL_TIERS.pref },
            boundaries: {
                strong: { color: "#9a9a9a", width: BLANK_WIDTH.strong },
                weak: { color: "#7c7c7c", width: BLANK_WIDTH.weak, dash: BLANK_DASH },
            },
            waterEdge: { width: BLANK_WIDTH.waterEdge },
        },
    },
}

// ------------------------------------------------------------------ Replacing colors

type Rgba = { r: number, g: number, b: number, a: number }

const parseColor = (s: string): Rgba | null => {
    const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s)
    if (m) { return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } }
    const h = /^#([0-9a-f]{6})$/i.exec(s)
    if (h) { const n = parseInt(h[1], 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 } }
    return null
}

/** Saturation (HSL S) and hue (degrees). */
const hueSat = ({ r, g, b }: Rgba) => {
    const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2, d = max - min
    if (d === 0) { return { hue: 0, sat: 0 } }
    const sat = d / (1 - Math.abs(2 * l - 1))
    const [rr, gg, bb] = [r / 255, g / 255, b / 255]
    const hue = max === rr ? 60 * (((gg - bb) / d) % 6) : max === gg ? 60 * ((bb - rr) / d + 2) : 60 * ((rr - gg) / d + 4)
    return { hue: (hue + 360) % 360, sat }
}

const toneColor = (tone: Tone, orig: Rgba): string => {
    const { hue, sat } = hueSat(orig)
    const pick = sat < 0.2 ? tone.plain : hue >= 180 && hue <= 250 ? tone.water ?? tone.accent ?? tone.plain : tone.accent ?? tone.plain
    const c = parseColor(pick)!
    return orig.a >= 1 ? pick : `rgba(${c.r},${c.g},${c.b},${+orig.a.toFixed(3)})`
}

/** Replaces every color string inside an expression (the shape of the expression stays). */
const recolor = (v: unknown, to: (c: Rgba) => string): unknown => {
    if (typeof v === "string") { const c = parseColor(v); return c ? (c.a === 0 ? v : to(c)) : v }
    if (Array.isArray(v)) { return v.map(x => recolor(x, to)) }
    return v
}

// ------------------------------------------------------------------ Assembly

type Layer = { id: string, type: string, source?: string, "source-layer"?: string, minzoom?: number, maxzoom?: number, filter?: unknown, layout?: Record<string, unknown>, paint?: Record<string, unknown> }
type Style = { version: number, name?: string, sources: Record<string, any>, glyphs?: string, sprite?: string, layers: Layer[] }

const categorize = (layers: Layer[]) => {
    const unknown: string[] = []
    const kept = layers.flatMap(layer => {
        if (layer.type === "background") { return [] }
        const rule = LAYER_RULES.find(([re]) => re.test(layer.id))
        if (!rule) { unknown.push(layer.id); return [] }
        return rule[1] ? [{ layer, category: rule[1] }] : []
    })
    if (unknown.length) { throw new Error(`振り分けの無い層（std.json が変わった？ LAYER_RULES に足す）：${unknown.join(", ")}`) }
    return kept
}

// ------------------------------------------------------------------ filter

type Expr = unknown

/** Splits ["step", ["zoom"], out0, z1, out1, ...] into breakpoints (no breakpoints if it is not a step). */
const zoomSteps = (e: Expr): { base: Expr, stops: [number, Expr][] } => {
    if (Array.isArray(e) && e[0] === "step" && JSON.stringify(e[1]) === '["zoom"]') {
        const stops: [number, Expr][] = []
        for (let i = 3; i < e.length; i += 2) { stops.push([e[i] as number, e[i + 1]]) }
        return { base: e[2], stops }
    }
    return { base: e, stops: [] }
}

const atZoom = ({ base, stops }: ReturnType<typeof zoomSteps>, z: number) =>
    stops.reduce((out, [at, e]) => (z >= at ? e : out), base)

/**
 * Joins two filters as "both must hold". A zoom step cannot be inside all (only at the top level),
 * so a step with both breakpoints combined is made and each segment is joined with all.
 */
const andFilter = (a: Expr | undefined, b: Expr): Expr => {
    if (a === undefined) { return b }
    const [sa, sb] = [zoomSteps(a), zoomSteps(b)]
    const zs = [...new Set([...sa.stops, ...sb.stops].map(([z]) => z))].sort((x, y) => x - y)
    const both = (z: number) => ["all", atZoom(sa, z), atZoom(sb, z)]
    return zs.length ? ["step", ["zoom"], both(-1), ...zs.flatMap(z => [z, both(z)])] : both(-1)
}

const notIn = (codes: readonly number[]) => ["!", ["in", ["get", "vt_code"], ["literal", codes]]]

/** Label filter. If keep is given, only those category codes are shown (LABEL_HIDDEN and LABEL_HIDDEN_BELOW apply either way). */
const labelFilter = (keep?: readonly number[]): Expr => {
    const show = (hidden: readonly number[]) => keep
        ? ["in", ["get", "vt_code"], ["literal", keep.filter(c => !hidden.includes(c))]]
        : notIn(hidden)
    const hiddenFrom = (i: number) => [...LABEL_HIDDEN, ...LABEL_HIDDEN_BELOW.slice(i).flatMap(([, c]) => c)]
    return LABEL_HIDDEN_BELOW.length
        ? ["step", ["zoom"], show(hiddenFrom(0)), ...LABEL_HIDDEN_BELOW.flatMap(([z], i) => [z, show(hiddenFrom(i + 1))])]
        : show(LABEL_HIDDEN)
}

/** Layers of labels along an angled line (the prefecture names at z8 to 10 are here too). */
const LINE_LABEL = "注記角度付き線"

/** Boundary layers from prefecture boundaries up (also regional and national affiliation boundaries below z8). */
const STRONG_BOUNDARY = /都府県界|地方界|国の所属界/

const without = (o: Record<string, unknown> | undefined, prefix: string) =>
    o ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(prefix))) : undefined

const buildStyle = (std: Style, { name, palette }: { name: string, palette: Palette }): Style => {
    const kept = categorize(std.layers).filter(({ category }) => category === "land" || palette.tones[category])
    const label = labelFilter(palette.labels)
    const waterEdge: Layer[] = palette.waterEdge ? [{
        id: "水域の縁", type: "line", source: "v", "source-layer": "WA", minzoom: 8, maxzoom: 14,
        filter: ["step", ["zoom"], notIn(WATER_THIN), 11, true],
        paint: { "line-color": palette.tones.shore!.plain, "line-width": palette.waterEdge.width },
    }] : []
    const layers: Layer[] = [
        { id: "background", type: "background", paint: { "background-color": ["step", ["zoom"], palette.sea, 8, palette.land] } },
        {
            // Land below z4 where there are no GSI tiles. Removed at z5 to 6 where it overlaps the GSI land (the coastline shapes do not match, so it is not kept).
            id: "ne_land", type: "fill", source: "ne", maxzoom: 6,
            paint: { "fill-color": palette.land, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 1, 6, 0] },
        },
        ...kept.flatMap(({ layer, category }) => {
            const paint = without(layer.paint, "icon-") ?? {}
            const layout = without(layer.layout, "icon-")
            const line = category === "boundary" && palette.boundaries
                ? palette.boundaries[STRONG_BOUNDARY.test(layer.id) ? "strong" : "weak"]
                : null
            // Palette boundaries are only color, width and dash (the dashes of std.json and the opacity lowered at z5 to 6 are dropped).
            const recolored = line ? { "line-color": line.color, "line-width": line.width, ...(line.dash ? { "line-dasharray": line.dash } : {}) } : Object.fromEntries(Object.entries(paint).map(([k, v]) => {
                if (category === "land") { return [k, recolor(v, () => palette.land)] }
                if (k === "text-halo-color") { return [k, recolor(v, () => palette.halo)] }
                return [k, recolor(v, c => toneColor(palette.tones[category]!, c))]
            }))
            const minzoom = Math.max(layer.minzoom ?? 0, MINZOOM[category] ?? 0)
            return [{
                ...layer,
                ...(minzoom ? { minzoom } : {}),
                ...(category === "label" ? { filter: andFilter(layer.filter, label) } : {}),
                ...(layout && Object.keys(layout).length ? {
                    layout: line ? { ...layout, "line-join": "round" }
                        : category === "label" && palette.labelSize ? {
                            ...layout,
                            "text-size": palette.labelSize.size,
                            "symbol-sort-key": ["case", ["in", ["get", "vt_code"], ["literal", palette.labelSize.first]], -1, layout["symbol-sort-key"] ?? 0],
                        } : layout,
                } : { layout: undefined }),
                paint: recolored,
            }, ...(category === "water" ? waterEdge : [])]
        }),
    ]
    return {
        version: 8,
        name,
        sources: {
            v: { ...std.sources.v, attribution: "国土地理院最適化ベクトルタイルを加工して作成" },
            ne: { type: "geojson", data: SERVED_AT + NE_FILE, maxzoom: 6, attribution: "Natural Earth" },
        },
        glyphs: std.glyphs,
            // When made into JSON, undefined layout entries vanish.
        layers: JSON.parse(JSON.stringify(palette.labelSize
            ? [...layers.filter(l => l.id !== LINE_LABEL), ...layers.filter(l => l.id === LINE_LABEL)]
            : layers)),
    }
}

/** Natural Earth land: drops attributes and rounds coordinates (consecutive identical points become one; collapsed rings are dropped). */
const slimLand = (geojson: any) => {
    const scale = 10 ** NE_DIGITS
    const ring = (r: number[][]) => {
        const out: number[][] = []
        for (const [x, y] of r) {
            const p = [Math.round(x * scale) / scale, Math.round(y * scale) / scale]
            const last = out[out.length - 1]
            if (!last || last[0] !== p[0] || last[1] !== p[1]) { out.push(p) }
        }
        return out.length >= 4 ? out : null
    }
    const polygon = (rings: number[][][]) => {
        const rs = rings.map(ring)
        return rs[0] ? rs.filter((r): r is number[][] => !!r) : null
    }
    const features = geojson.features.flatMap((f: any) => {
        const g = f.geometry
        const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(polygon).filter(Boolean)
        return polys.length ? [{ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: polys } }] : []
    })
    return { type: "FeatureCollection", features }
}

// ------------------------------------------------------------------ Run

const fetchPinned = async ({ url, sha256 }: { url: string, sha256: string }) => {
    const res = await fetch(url)
    if (!res.ok) { throw new Error(`${url}：${res.status}`) }
    const body = Buffer.from(await res.arrayBuffer())
    const got = createHash("sha256").update(body).digest("hex")
    if (got !== sha256) { throw new Error(`${url}：sha256 が違う（${got}。中身を確認してから固定し直す）`) }
    return JSON.parse(body.toString("utf8"))
}

const std = await fetchPinned(STD) as Style
const land = await fetchPinned(NE_LAND)

mkdirSync(OUT_DIR, { recursive: true })
for (const [key, def] of Object.entries(PALETTES)) {
    const file = path.join(OUT_DIR, `gsi_vector_${key}.json`)
    const style = buildStyle(std, def)
    writeFileSync(file, JSON.stringify(style, null, 1) + "\n")
    console.log(`${path.relative(process.cwd(), file)}：${style.layers.length} 層`)
}
const neFile = path.join(OUT_DIR, NE_FILE)
writeFileSync(neFile, JSON.stringify(slimLand(land)) + "\n")
console.log(`${path.relative(process.cwd(), neFile)}`)
