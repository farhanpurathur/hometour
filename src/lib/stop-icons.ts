export type StopIconKey =
  | "house"
  | "other_house"
  | "shop"
  | "cafe"
  | "hotel"
  | "tour_place"
  | "swim"
  | "prayer"
  | "fuel"
  | "other";

export interface StopIconOption {
  key: StopIconKey;
  emoji: string;
  label: string;
}

export const STOP_ICONS: StopIconOption[] = [
  { key: "house", emoji: "🏠", label: "House" },
  { key: "other_house", emoji: "🏡", label: "Other House" },
  { key: "shop", emoji: "🛍️", label: "Shop" },
  { key: "cafe", emoji: "☕", label: "Cafe / Tea" },
  { key: "hotel", emoji: "🏨", label: "Hotel / Dine" },
  { key: "tour_place", emoji: "🏞️", label: "Tour Place" },
  { key: "swim", emoji: "🏊", label: "Swim / Pool" },
  { key: "prayer", emoji: "🕌", label: "Prayer / Spot" },
  { key: "fuel", emoji: "⛽", label: "Pitstop / Fuel" },
  { key: "other", emoji: "📍", label: "Other Place" },
];

export function getStopIcon(key: string | null | undefined): StopIconOption {
  return STOP_ICONS.find((s) => s.key === key) || STOP_ICONS[0];
}
