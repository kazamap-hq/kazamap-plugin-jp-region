# Outbound connections of the Japan pack

> For: the administrator who decides which outside hosts a kazamap with the Japan pack (jp in the all_jp bundle) may reach.
> What the jp pack adds to the core guide "Outbound connections" (network). The Japanese version is in the ja_jp pack (`guides/ja_JP/jp-network.md`). **Keep the section numbers the same in every translation.** The full list for a pack version is printed by `plugin-api/check.ts plugins/all_jp/jp`.

---

## 1. From the browser (basemaps)

| Basemap | Hosts |
|---|---|
| GSI (pale, aerial photo, vector) | `cyberjapandata.gsi.go.jp`, `gsi-cyberjapan.github.io` |

You can limit the basemaps in use under "Countries/regions and map" in System settings (core guide §2.1).

## 2. From api (fetching public data)

| Publisher | Host |
|---|---|
| National Land Numerical Information (MLIT) | `nlftp.mlit.go.jp` |
| Address Base Registry (Digital Agency). Also the towns for the search box | `data.address-br.digital.go.jp` |
| e-Stat | `www.e-stat.go.jp` |
| Japan Meteorological Agency | `www.data.jma.go.jp` |
| Japan Post (postal codes) | `www.post.japanpost.jp` |
| The ready-made blank map (a release of [kazamap-basemaps](https://github.com/kazamap-hq/kazamap-basemaps)) | `github.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com` |

Fetching stops with `import.scenario_fetch: false` (core guide §3.1).

## 3. Closed networks

On a network closed to the internet (for example LGWAN for Japanese local governments), follow §6 of the core guide: import public data by handing over the files, add the blank map from its two ready-made files, and build the towns for the search box from files ([Searching for places in Japan](jp-search.md) §4).
