import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { HomeTourApp, type InitialAppData } from "@/components/HomeTourApp";
import type { Profile, TripSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [
    pRes,
    sRes,
    shRes,
    mRes,
    phRes,
    cRes,
    clRes,
    lrRes,
    cmRes,
    crRes,
    tsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").order("display_name"),
    supabase.from("stops").select("*").order("day_number").order("sort_order"),
    supabase.from("stop_hosts").select("*"),
    supabase.from("menu_items").select("*").order("sort_order"),
    supabase
      .from("photos")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(120),
    supabase.from("cars").select("*").order("name"),
    supabase.from("car_locations").select("*"),
    supabase
      .from("location_requests")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase
      .from("chat_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(80),
    supabase.from("chat_reactions").select("*"),
    supabase.from("trip_settings").select("*").eq("id", 1).single(),
  ]);

  const initialMessages = (cmRes.data || []).slice().reverse();

  const profiles = (pRes.data || []) as Profile[];
  const currentUser =
    profiles.find((p) => p.id === user.id) ??
    ({
      id: user.id,
      username: (user.email || "user").split("@")[0],
      display_name:
        (user.user_metadata?.display_name as string) || "Batchmate",
      role: user.app_metadata?.role === "admin" ? "admin" : "user",
      avatar_url: null,
      avatar_public_id: null,
      phone: null,
      car_id: null,
      approved_map_url: null,
      approved_lat: null,
      approved_lng: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } satisfies Profile);

  const settings = (tsRes.data as TripSettings | null) ?? {
    id: 1,
    app_name: "Home Tour",
    batch_name: "Batch Home Tour",
    total_days: 3,
    start_date: null,
    announcement: null,
    updated_at: new Date().toISOString(),
  };

  const initial: InitialAppData = {
    currentUser,
    profiles,
    stops: sRes.data || [],
    stopHosts: shRes.data || [],
    menuItems: mRes.data || [],
    photos: phRes.data || [],
    cars: cRes.data || [],
    carLocations: clRes.data || [],
    locationRequests: lrRes.data || [],
    messages: initialMessages,
    reactions: crRes.data || [],
    settings,
  };

  return <HomeTourApp initial={initial} />;
}