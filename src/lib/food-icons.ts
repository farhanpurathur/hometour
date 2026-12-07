import type { DietaryType, FoodType } from "./types";

export interface FoodIconOption {
  key: string;
  label: string;
  emoji: string;
  defaultType: FoodType;
}

export const FOOD_ICONS: FoodIconOption[] = [
  { key: "biryani", label: "Biryani / Rice", emoji: "🍛", defaultType: "lunch" },
  { key: "meal", label: "Full Sadya / Meal", emoji: "🍽️", defaultType: "lunch" },
  { key: "parotta", label: "Parotta / Roti", emoji: "🫓", defaultType: "dinner" },
  { key: "chicken", label: "Chicken / Fry", emoji: "🍗", defaultType: "lunch" },
  { key: "fish", label: "Fish Curry / Fry", emoji: "🐟", defaultType: "lunch" },
  { key: "meat", label: "Beef / Mutton", emoji: "🥩", defaultType: "dinner" },
  { key: "noodles", label: "Noodles / Pasta", emoji: "🍜", defaultType: "dinner" },
  { key: "dosa", label: "Dosa / Appam", emoji: "🥞", defaultType: "breakfast" },
  { key: "idli", label: "Idli / Puttu", emoji: "🍚", defaultType: "breakfast" },
  { key: "sandwich", label: "Sandwich / Roll", emoji: "🥪", defaultType: "snack" },
  { key: "burger", label: "Burger / Bun", emoji: "🍔", defaultType: "snack" },
  { key: "pizza", label: "Pizza", emoji: "🍕", defaultType: "snack" },
  { key: "samosa", label: "Samosa / Puffs", emoji: "🥟", defaultType: "snack" },
  { key: "fries", label: "Chips / Fries", emoji: "🍟", defaultType: "snack" },
  { key: "egg", label: "Egg Roast / Omelette", emoji: "🍳", defaultType: "breakfast" },
  { key: "salad", label: "Salad / Veg", emoji: "🥗", defaultType: "lunch" },
  { key: "fruit", label: "Fresh Fruits", emoji: "🍉", defaultType: "snack" },
  { key: "chai", label: "Chai / Tea", emoji: "🍵", defaultType: "drink" },
  { key: "coffee", label: "Coffee", emoji: "☕", defaultType: "drink" },
  { key: "juice", label: "Fresh Juice", emoji: "🧃", defaultType: "drink" },
  { key: "soda", label: "Cool Drink / Shake", emoji: "🥤", defaultType: "drink" },
  { key: "coconut", label: "Tender Coconut", emoji: "🥥", defaultType: "drink" },
  { key: "payasam", label: "Payasam / Halwa", emoji: "🍮", defaultType: "dessert" },
  { key: "icecream", label: "Ice Cream", emoji: "🍨", defaultType: "dessert" },
  { key: "cake", label: "Cake / Pastry", emoji: "🍰", defaultType: "dessert" },
  { key: "sweet", label: "Sweets / Laddu", emoji: "🍬", defaultType: "dessert" },
  { key: "cookie", label: "Biscuits / Cookies", emoji: "🍪", defaultType: "snack" },
  { key: "utensils", label: "Special Dish", emoji: "🍲", defaultType: "lunch" },
];

export const FOOD_TYPE_LABELS: Record<FoodType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snacks",
  drink: "Drinks",
  dessert: "Dessert",
};

export const DIETARY_LABELS: Record<
  DietaryType,
  { label: string; badgeClass: string; dotClass: string }
> = {
  veg: {
    label: "Veg",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-600",
  },
  non_veg: {
    label: "Non-Veg",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
  },
  egg: {
    label: "Egg",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    dotClass: "bg-amber-500",
  },
  vegan: {
    label: "Vegan",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
    dotClass: "bg-teal-600",
  },
  beverage: {
    label: "Drink",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    dotClass: "bg-sky-600",
  },
};

export function getFoodIcon(key: string): FoodIconOption {
  return FOOD_ICONS.find((f) => f.key === key) ?? FOOD_ICONS[FOOD_ICONS.length - 1];
}
