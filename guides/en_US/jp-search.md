# Searching for places in Japan

> For: anyone who uses the search box at the top left of a map of Japan, and the administrator who decides whether town-level search is built ("Build").
> What the Japan packs (jp and ja_jp in the all_jp bundle) add to the core map search. How the search box itself works is in the core guide "Searching for a place on the map" (map-search). The Japanese version is in the ja_jp pack (`guides/ja_JP/jp-search.md`). **Keep the section numbers the same in every translation.**

---

> **Status:** searching by typing a **name** (place names, towns, readings) is **switched off for now** and kept as a future feature. §2 and §4 describe name search as it is built. What works today is a latitude/longitude (§3) and browsing by division (§1).

## 1. Browsing by division (Japan)

- The list opened by the **tree icon** at the right end of the search box drills down in Japan as prefecture → municipality (→ ward of a large city) → town (大字・丁目)
- Prefectures, municipalities and the wards of the large cities are in the jp pack's **master** list. They work with no import
- Towns appear only after they have been built in System settings (§4); until then the list stops at the municipality (or ward)
- The box above the list narrows by a part of the name, and also by a reading in kana from its start (§2)

## 2. Typing a reading (kana)

Added by the ja_jp pack.

- Type hiragana, katakana or half-width katakana instead of kanji (`しんじゅく`, `シンジュク`, `ｼﾝｼﾞｭｸ`). They are treated as the same, and small kana (`ゃ`, `っ`) match their large forms (`や`, `つ`). The long-vowel mark `ー` is kept as it is
- A reading is matched at the **start** only, from **two characters** (`しんじゅ` finds `新宿区`, `東京都新宿区`), so candidates appear while you type, before conversion. The inside of a reading is not matched, and a reading never produces a "similar name" result
- Municipalities (prefectures, cities, wards): always available. The readings come with the master list
- Towns: the readings come from the ABR town list that §4 builds. Where the ABR has no reading for a town, that town is found by its name only. Towns built before readings were supported need a rebuild ("Rebuild", with "Fetch again even if up to date")
- If a hiragana or katakana input also appears inside a name, name matches are listed before reading matches

## 3. 北緯・東経 and 度分秒

Added by the ja_jp pack. Besides the core ways of writing a coordinate (`35.68, 139.76`, `35°41'N` and so on), these are read as coordinates:

- `北緯35.68 東経139.76`, `北緯35度41分12秒 東経139度46分`
- `35度41分12秒` (degrees, minutes and seconds written with 度・分・秒)

## 4. Town-level search: "Build"

By default only the master list is searched (down to municipalities and wards). To find **towns (町字)** — about 740,000 rows from the Digital Agency's ABR — an administrator builds them once. How to build (the setup card, System settings → "App", closed networks) is in §4 of the core guide [Searching for a place on the map](map-search.md).

- The build downloads about 16 MB (the town list)
- A town is matched at the **start** or **anywhere** in its name (`新宿区` finds `東京都新宿区`). Readings (§2) work too
- ABR tables you imported into your own database are not used by search

## 5. Limits you should know about

- **Many Japanese towns have no coordinates of their own.** Those fall back to a larger area, and the precision line says so
- **Kyoto street names** (`烏丸通四条上る` and the like) are skipped and the ward and town name are used; a street-name-only address finds the ward only
- **Land lot numbers (地番)** and house numbers are not searched (towns are the finest level)
- Very short names can be missed even by the "similar name" results (`八皇子` for `八王子`)
