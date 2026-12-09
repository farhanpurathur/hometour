export interface EmojiCategory {
  label: string;
  emojis: string[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    label: "Vibes",
    emojis: [
      "😀", "😂", "🥹", "😍", "🤩", "😎", "🥳", "😴",
      "🤯", "😅", "🙌", "👏", "🔥", "❤️", "💯", "✨",
    ],
  },
  {
    label: "Tour",
    emojis: [
      "🚗", "🚐", "🛣️", "📍", "🗺️", "⛽", "🏁", "🏡",
      "📸", "🎥", "🎵", "⏰", "👋", "👍", "👌", "🙏",
    ],
  },
  {
    label: "Food",
    emojis: [
      "🍛", "🍗", "🍲", "🥗", "☕", "🍵", "🥤", "🍰",
      "🍨", "🍉", "🍕", "🍔", "🌶️", "😋", "🤤", "🥳",
    ],
  },
];

export interface TourSticker {
  id: string;
  emoji: string;
  label: string;
  subtitle: string;
  gradient: string;
}

export const TOUR_STICKERS: TourSticker[] = [
  {
    id: "convoy_go",
    emoji: "🚗💨",
    label: "Convoy Moving!",
    subtitle: "Let's roll!",
    gradient: "from-emerald-500 to-teal-600",
  },
  {
    id: "biryani_time",
    emoji: "🍛🔥",
    label: "Food Time!",
    subtitle: "Starving mode ON",
    gradient: "from-amber-500 to-orange-600",
  },
  {
    id: "chai_break",
    emoji: "☕✨",
    label: "Chai Break!",
    subtitle: "Tea pitstop?",
    gradient: "from-yellow-500 to-amber-600",
  },
  {
    id: "almost_there",
    emoji: "📍⏳",
    label: "Almost There!",
    subtitle: "Just 5 mins",
    gradient: "from-blue-500 to-indigo-600",
  },
  {
    id: "host_welcome",
    emoji: "🏡💐",
    label: "Welcome Home!",
    subtitle: "Gate is open!",
    gradient: "from-rose-500 to-pink-600",
  },
  {
    id: "photo_time",
    emoji: "📸🤩",
    label: "Selfie Time!",
    subtitle: "Say cheese!",
    gradient: "from-violet-500 to-purple-600",
  },
  {
    id: "car_nap",
    emoji: "😴💤",
    label: "Car Nap",
    subtitle: "Wake at gate",
    gradient: "from-slate-600 to-slate-800",
  },
  {
    id: "super_chef",
    emoji: "👨‍🍳👌",
    label: "10/10 Feast!",
    subtitle: "Unbelievable food",
    gradient: "from-emerald-600 to-green-700",
  },
  {
    id: "wrong_turn",
    emoji: "🗺️😅",
    label: "Wrong Turn!",
    subtitle: "U-turn alert",
    gradient: "from-orange-500 to-rose-600",
  },
  {
    id: "hurry_up",
    emoji: "⏰🏃",
    label: "Hurry Up!",
    subtitle: "Engine running!",
    gradient: "from-red-500 to-rose-700",
  },
  {
    id: "snacks_loaded",
    emoji: "🥟😋",
    label: "Snacks OP!",
    subtitle: "Best car crew",
    gradient: "from-cyan-500 to-blue-600",
  },
  {
    id: "best_batch",
    emoji: "🎉🏆",
    label: "Best Batch!",
    subtitle: "Home Tour vibes",
    gradient: "from-indigo-600 to-fuchsia-600",
  },
];

export function getStickerById(id: string | null | undefined): TourSticker | null {
  if (!id) return null;
  return TOUR_STICKERS.find((s) => s.id === id) || null;
}
