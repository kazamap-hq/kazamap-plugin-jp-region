# kazamap-plugin-jp-region

The Japan region pack for [kazamap](https://github.com/kazamap-hq/kazamap), part of the bundle `kazamap-plugin-jp` (`plugins/all_jp/jp`). The language pack `ja_jp` (Japanese screens and guides, era dates, Shift_JIS) and the coordinate systems pack `jp_crs` (SRIDs) are in the same bundle.

| What | Files |
|---|---|
| Code keys: local government codes (with or without the check digit), postal codes, the standard grid squares (JIS X 0410) to polygons | `shared/code_keys.ts`, `shared/mesh.ts` |
| Value readings: e-Stat table symbols (`-`, `X`, `*`) to null (`jp.estat_value`) | `shared/normalize.ts` |
| Reference types and public data scenarios: National Land Numerical Information (administrative areas N03, railways, bus stops, schools, medical institutions, land prices and more, with English column names for the coded attributes), Japan Post postal codes (KEN_ALL), the Address Base Registry (towns, blocks, residences, parcels), e-Stat small areas of the 2020 census and their tables, JMA forecast areas, guides for data you download by hand | `shared/references.ts`, `shared/scenarios.ts`, `shared/ksj.ts`, `shared/ksj_lists.ts`, `shared/estat.ts`, `shared/jma.ts`, `shared/guides.ts` |
| Readers for the GSI Fundamental Geospatial Data (JPGIS 2.1 GML, vector and DEM) | `shared/fgd.ts` |
| Geocoder `jp.abr`: addresses to points on the Address Base Registry | `shared/geocode.ts` |
| Basemaps: GSI tiles (pale, photo), styles for the GSI optimized vector tiles (standard, pale, dark, blank), and the blank maps `jp_blank` and `jp_blank_dark` made from the master (ready-made files are in [kazamap-basemaps](https://github.com/kazamap-hq/kazamap-basemaps)); the map font Noto Sans CJK JP | `shared/index.ts`, `data/styles/`, `data/basemaps/`, `data/fonts.json` |
| Region master `jp.area`: prefectures (47), municipalities (13,729 rows, with former versions since 1970) and wards of designated cities (225): names, parents, periods of validity, bboxes, representative points and simplified boundaries. Made by `tools/masters/build.mts` from Statistics LOD and N03 (`prefectures.gen.ts` and `cities.gen.ts` are generated from it) | `shared/masters.ts`, `data/masters/jp_area.jsonl`, `tools/masters/` |
| SRID scoring by prefecture: the plane rectangular zones of each prefecture, finding the municipality a point falls in | `shared/srid.ts` |
| Guides: the public data list, searching for places in Japan, the network hosts this pack reaches (English; the Japanese ones are in `ja_jp`) | `guides/en_US/` |

## Use

Clone the bundle `kazamap-plugin-jp` into kazamap's `plugins/all_jp` (see its README) and choose Japan in setup (`regions: [jp]` in `app.yaml`).

## Remake the region master and the styles

When the codes or boundaries change (N03 has a new edition every year). Fix the editions in `tools/masters/build.mts`, then run it. It needs docker and unzip (simplification runs in a throwaway PostGIS container with GEOS 3.12 or later):

```bash
cd kazamap/api && npx tsx ../plugins/all_jp/jp/tools/masters/build.mts --cache ~/.cache/kazamap-jp-masters
```

```bash
cd kazamap/api && npx tsx ../plugins/all_jp/jp/tools/styles/build.mts
```

See the comments at the top of each script for the sources and options.

## Check

From kazamap's `api` folder (kazamap's `plugin-api/README.md`):

```bash
cd kazamap/api && npx tsx ../plugin-api/check.ts ../plugins/all_jp/jp --official
```

```bash
cd kazamap/api && npx tsx ../plugin-api/harness/run.ts ../plugins/all_jp/jp
```

The golden tests of a build with the whole bundle are in the bundle (`test/golden/run.sh`).

## License

Apache-2.0 (the pack's code). The region master is derived from Statistics LOD (Statistics Bureau of Japan) and the National Land Numerical Information (MLIT) under CC BY 4.0; the basemap styles are derived from the GSI optimized vector tiles under the GSI Content Terms of Use. See `NOTICE`.
