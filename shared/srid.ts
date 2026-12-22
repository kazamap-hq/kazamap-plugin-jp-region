// Regional parts of the SRID scoring hints for Japan (subdivisions and locateReference of SridProvider).
// The SRID table, candidates, datums and text hints are in the CRS pack jp_crs (jp_crs/shared/srid.ts).
// Zone numbers (keys of PLANE_ZONE_PREFECTURES) are the same as the plane rectangular zones of jp_crs (1 to 19).
import type { SridProvider } from "kazamap-plugin-api"
import { PREFECTURES } from "./prefectures"

/**
 * Plane rectangular zone -> prefectures that use it (a summary of Ministry of Land, Infrastructure, Transport and Tourism Notice No. 9 of 2002; zones for islands are looked at only per prefecture).
 * Hokkaido (11 to 13), Kagoshima (1, 2), Tokyo (9, 14, 18, 19) and Okinawa (15 to 17) span several zones.
 */
const PLANE_ZONE_PREFECTURES: Record<number, string[]> = {
    1: ["長崎県", "鹿児島県"],
    2: ["福岡県", "佐賀県", "熊本県", "大分県", "宮崎県", "鹿児島県"],
    3: ["山口県", "島根県", "広島県"],
    4: ["香川県", "愛媛県", "徳島県", "高知県"],
    5: ["兵庫県", "鳥取県", "岡山県"],
    6: ["京都府", "大阪府", "福井県", "滋賀県", "三重県", "奈良県", "和歌山県"],
    7: ["石川県", "富山県", "岐阜県", "愛知県"],
    8: ["新潟県", "長野県", "山梨県", "静岡県"],
    9: ["東京都", "福島県", "栃木県", "茨城県", "埼玉県", "千葉県", "群馬県", "神奈川県"],
    10: ["青森県", "秋田県", "山形県", "岩手県", "宮城県"],
    11: ["北海道"], 12: ["北海道"], 13: ["北海道"],
    14: ["東京都"], 15: ["沖縄県"], 16: ["沖縄県"], 17: ["沖縄県"], 18: ["東京都"], 19: ["東京都"],
}

export const JP_SRID: SridProvider = {
    subdivisions: { label: { ja_JP: "都道府県", en_US: "prefecture" }, names: [...PREFECTURES], zones: PLANE_ZONE_PREFECTURES },
    // Checks, with the municipality containing the converted point (N03 of National Land Numerical Information), whether it matches the prefecture and municipality in the address.
    locateReference: "jp.municipality",
}
