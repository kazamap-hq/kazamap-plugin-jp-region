// Japan region pack: basemaps and fonts, SRID hints, code keys, Standard Grid Square (Hyojun Chiiki Mesh), Basic Map Information readers,
// open data scenarios (reference data) and column presets for National Land Numerical Information (Kokudo Suchi Joho).
// Open data and column presets are data-only manifests (scenarios.ts). Reference data kinds are in references.ts and the ABR geocoder is in geocode.ts. The region master is in masters.ts.
// Language things (wareki, word dictionaries, encodings, guide translations) are in ja_jp and the SRID table is in jp_crs (all three are bundled in all_jp).
// The only SRID hints left here are the prefecture-to-zone mapping and the municipalities that contain a point (srid.ts); the words are only column names that are regional conventions.
import type { RegionPack } from "kazamap-plugin-api"
import { JP_CODE_KEYS } from "./code_keys"
import { JP_ESTAT_SCENARIO_GROUPS, JP_ESTAT_SCENARIOS } from "./estat"
import { FGD_DEM_READER, FGD_READER } from "./fgd"
import { JP_ABR_GEOCODER } from "./geocode"
import { JP_GUIDE_SCENARIO_GROUPS, JP_GUIDE_SCENARIOS } from "./guides"
import { JP_JMA_SCENARIO_GROUPS, JP_JMA_SCENARIOS } from "./jma"
import { JP_AREA_MASTER } from "./masters"
import { JP_MESH } from "./mesh"
import { JP_NORMALIZERS } from "./normalize"
import { JP_SCENARIO_GROUPS, JP_SCENARIOS } from "./scenarios"
import { JP_REFERENCES } from "./references"
import { JP_SRID } from "./srid"

const pack: RegionPack = {
    basemaps: [
        {
            id: "gsi_pale",
            label: { ja_JP: "地理院タイル（淡色）", en_US: "GSI tiles (pale)" },
            type: "raster",
            tiles: ["https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png"],
            tileSize: 256,
            minzoom: 2,
            maxzoom: 18,
            attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
            locales: ["ja_JP"],
        },
        {
            // Optimized vector tiles (https://github.com/gsi-cyberjapan/optimal_bvmap; trial release). GSI publishes only the standard style (the pale one is the raster gsi_pale).
            // Tiles are pmtiles://; label fonts are GSI glyphs (e.g. NotoSansJP-Regular, fetched by the basemap font routing). The attribution is in the style source's attribution.
            id: "gsi_vector_std",
            label: { ja_JP: "地理院 最適化ベクトルタイル（標準）", en_US: "GSI optimized vector tiles (standard)" },
            type: "style",
            url: "https://gsi-cyberjapan.github.io/optimal_bvmap/style/std.json",
        },
        {
            // Pale and dark versions of the optimized vector tiles, recolored for overlaying geometry (tools/styles/build.mts builds them from std.json and the web UI serves data/styles at /basemaps/jp/).
            // Below z4 it is the Natural Earth land (ne_50m_land.geojson in the same pack). The attribution is in the style source's attribution.
            id: "gsi_vector_pale",
            label: { ja_JP: "地理院ベクトル（淡色）", en_US: "GSI vector (pale)" },
            type: "style",
            url: "/basemaps/jp/gsi_vector_pale.json",
        },
        {
            id: "gsi_vector_dark",
            label: { ja_JP: "地理院ベクトル（ダーク）", en_US: "GSI vector (dark)" },
            type: "style",
            url: "/basemaps/jp/gsi_vector_dark.json",
            // The jp recommendation (recommended.basemap in kazamap-plugin.json). It is the default for both light and dark in the first setup.
            tone: "dark",
        },
        {
            // Blank basemap for print backgrounds (build.mts builds it from the same std.json). Land and water, coastline, prefecture and municipality boundaries (in the tiles from z11), and
            // only prefecture, municipality and town block names (in this order, with smaller text). tone is omitted (light).
            id: "gsi_vector_blank",
            label: { ja_JP: "地理院ベクトル（白地図）", en_US: "GSI vector (blank map)" },
            type: "style",
            url: "/basemaps/jp/gsi_vector_blank.json",
        },
        {
            // Dark version of the blank basemap (same content, only the colors are inverted).
            id: "gsi_vector_blank_dark",
            label: { ja_JP: "地理院ベクトル（白地図・ダーク）", en_US: "GSI vector (blank map, dark)" },
            type: "style",
            url: "/basemaps/jp/gsi_vector_blank_dark.json",
            tone: "dark",
        },
        {
            // Latest nationwide photos (seamless). Zoom 2 to 8 is the world satellite mosaic and 9 to 13 is Landsat8, so the credits in the notes of the GSI tile list are also listed.
            // Latest only (no photos by era). Selectable for all purposes (not only import and shape editing).
            id: "gsi_photo",
            label: { ja_JP: "地理院タイル（写真）", en_US: "GSI tiles (aerial photo)" },
            type: "raster",
            tiles: ["https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"],
            tileSize: 256,
            minzoom: 2,
            maxzoom: 18,
            attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>（全国最新写真（シームレス））'
                + "・データソース：Landsat8画像（GSI,TSIC,GEO Grid/AIST）, Landsat8画像（courtesy of the U.S. Geological Survey）, 海底地形（GEBCO）"
                + "・Images on 世界衛星モザイク画像 obtained from site https://lpdaac.usgs.gov/data_access maintained by the NASA Land Processes Distributed Active Archive Center (LP DAAC), USGS/Earth Resources Observation and Science (EROS) Center, Sioux Falls, South Dakota"
                + "・GRUS画像（© Axelspace）",
            tone: "imagery",
        },
    ],
    fonts: [
        {
            // Japanese glyphs (a pbf zip built in a kazamap-hq/kazamap-fonts release from the OTF of notofonts/noto-cjk; Latin, Greek, Cyrillic and Hangul are included). The original is data/fonts.json.
            id: "noto_sans_cjk_jp",
            label: { ja_JP: "Noto Sans CJK JP", en_US: "Noto Sans CJK JP (Japanese)" },
            fonts: ["Noto Sans CJK JP Regular", "Noto Sans CJK JP Bold"],
            locales: ["ja_JP"],
        },
    ],
    srid: JP_SRID,
    normalizers: JP_NORMALIZERS,
    codeKeys: JP_CODE_KEYS,
    grids: [JP_MESH],
    words: {
        // Municipality code, postal code, grid square code and similar stay text even when they look numeric.
        // The words for "code", "number" and "ID" are in the ja_jp language pack.
        codeColumn: { tokens: ["jis", "mesh"], substrings: ["郵便", "メッシュ"] },
    },
    readers: [FGD_READER, FGD_DEM_READER],
    // Guides for data downloaded by hand (guides.ts) come after the automatic ones. e-Stat (estat.ts) and the Japan Meteorological Agency (jma.ts) are fetched automatically.
    scenarioGroups: [...JP_SCENARIO_GROUPS, ...JP_ESTAT_SCENARIO_GROUPS, ...JP_JMA_SCENARIO_GROUPS, ...JP_GUIDE_SCENARIO_GROUPS],
    scenarios: [...JP_SCENARIOS, ...JP_ESTAT_SCENARIOS, ...JP_JMA_SCENARIOS, ...JP_GUIDE_SCENARIOS],
    references: JP_REFERENCES,
    geocoders: [JP_ABR_GEOCODER],
    // Region master (prefectures, municipalities, wards of designated cities). The data is data/masters/jp_area.jsonl (the api copies it).
    masters: [JP_AREA_MASTER],
    // Blank basemap built from the master. Low zooms use the master and z11 and above use N03. Separate from gsi_vector_blank, it is the blank map of the administrative boundaries
    // as of the master (for when GSI is down or on a closed network). Colors match gsi_vector_blank. Label fonts are GSI glyphs.
    generatedBasemaps: [{
        id: "jp_blank",
        label: { ja_JP: "日本の行政区画の白地図", en_US: "Japan administrative blank map" },
        attribution: JP_AREA_MASTER.source.attribution,
        layers: [
            { id: "pref", master: "jp.area", level: "pref", kind: "polygon", detail: { scenario: "jp.ksj.n03" } },
            // A designated city goes into the municipality layer as a city, and its wards go into a separate (dashed) layer. Wards are a boundary layer:
            // drawing the outline of polygons as lines would draw edges shared with the neighboring ward twice, filling the dash gaps so that they look solid.
            { id: "municipality", master: "jp.area", level: "municipality", kind: "polygon", minzoom: 6, detail: { scenario: "jp.ksj.n03" } },
            { id: "ward_boundary", master: "jp.area", level: "ward", kind: "boundary", minzoom: 9, detail: { scenario: "jp.ksj.n03" } },
            { id: "pref_label", master: "jp.area", level: "pref", kind: "point", minzoom: 4 },
            { id: "municipality_label", master: "jp.area", level: "municipality", kind: "point", minzoom: 9 },
            { id: "ward_label", master: "jp.area", level: "ward", kind: "point", minzoom: 11 },
        ],
        style: "data/basemaps/jp_blank.json",
        variants: [{
            id: "jp_blank_dark",
            label: { ja_JP: "日本の行政区画の白地図（ダーク）", en_US: "Japan administrative blank map (dark)" },
            tone: "dark",
            style: "data/basemaps/jp_blank_dark.json",
        }],
        // Built from the master and source boundaries above. Make a new release when they or the layers change (otherwise it is marked out of date once installed)
        prebuilt: {
            url: "https://github.com/kazamap-hq/kazamap-basemaps/releases/download/2026-12-27/jp_blank.json",
            sha256: "33c5aeeb9ca0d701e72e92ebfd86ce1513789a4b04087c05fa5d88a4f4b8cde8",
            bytes: 77935223,
        },
    }],
}

export default pack
