export type UserRole = "admin" | "user";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  avatar_url: string | null;
  avatar_public_id: string | null;
  phone: string | null;
  car_id: string | null;
  approved_map_url: string | null;
  approved_lat: number | null;
  approved_lng: number | null;
  created_at: string;
  updated_at: string;
}

export interface Car {
  id: string;
  name: string;
  color: string;
  plate_number: string | null;
  head_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CarLocation {
  car_id: string;
  lat: number | null;
  lng: number | null;
  heading: number | null;
  speed: number | null;
  accuracy: number | null;
  is_tracking: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface LocationRequest {
  id: string;
  user_id: string;
  map_url: string;
  lat: number | null;
  lng: number | null;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  reviewed_by: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface Stop {
  id: string;
  title: string | null;
  icon_key?: string | null;
  day_number: number;
  sort_order: number;
  map_url: string | null;
  lat: number | null;
  lng: number | null;
  planned_time_label: string | null;
  duration_minutes: number;
  status: "upcoming" | "current" | "completed" | "skipped";
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StopHost {
  id: string;
  stop_id: string;
  user_id: string;
  created_at: string;
}

export type FoodType =
  | "breakfast"
  | "lunch"
  | "dinner"
  | "snack"
  | "drink"
  | "dessert";

export type DietaryType = "veg" | "non_veg" | "egg" | "vegan" | "beverage";

export interface MenuItem {
  id: string;
  stop_id: string;
  name: string;
  food_type: FoodType;
  dietary: DietaryType;
  icon_key: string;
  sort_order: number;
  created_at: string;
}

export interface PhotoItem {
  id: string;
  uploader_id: string;
  category: "general" | "house";
  target_user_id: string | null;
  stop_id: string | null;
  cloudinary_url: string;
  cloudinary_public_id: string;
  media_type?: "image" | "video" | "audio" | "file" | null;
  file_name?: string | null;
  caption: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  body: string | null;
  media_type: "image" | "video" | "audio" | "sticker" | "file" | null;
  media_url: string | null;
  media_public_id: string | null;
  media_name?: string | null;
  reply_to_id: string | null;
  is_pinned: boolean;
  is_deleted: boolean;
  edited_at: string | null;
  created_at: string;
}

export interface ChatReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface TripSettings {
  id: number;
  app_name: string;
  batch_name: string;
  total_days: number;
  start_date: string | null;
  announcement: string | null;
  updated_at: string;
}