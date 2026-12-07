import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const FALLBACK_MODELS = [
  process.env.OPENROUTER_MODEL || "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3.5-super-vl:free",
];

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();

  if (!claimsData?.claims?.sub) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OpenRouter API key is missing" },
      { status: 500 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0) {
    return NextResponse.json(
      { error: "Prompt messages are required" },
      { status: 400 }
    );
  }

  const [
    { data: settings },
    { data: stops },
    { data: stopHosts },
    { data: profiles },
    { data: menuItems },
    { data: cars },
    { data: carLocations },
    { count: photoCount },
  ] = await Promise.all([
    supabase
      .from("trip_settings")
      .select("app_name, batch_name, total_days, start_date, announcement")
      .eq("id", 1)
      .single(),
    supabase
      .from("stops")
      .select(
        "id, title, day_number, sort_order, planned_time_label, duration_minutes, status, notes, lat, lng"
      )
      .order("day_number", { ascending: true })
      .order("sort_order", { ascending: true }),
    supabase.from("stop_hosts").select("stop_id, user_id"),
    supabase.from("profiles").select("id, display_name, username, car_id"),
    supabase.from("menu_items").select("stop_id, name, food_type, dietary"),
    supabase.from("cars").select("id, name, plate_number, head_user_id"),
    supabase
      .from("car_locations")
      .select("car_id, lat, lng, is_tracking, updated_at"),
    supabase.from("photos").select("id", { count: "exact", head: true }),
  ]);

  const profileMap = new Map(
    (profiles || []).map((p) => [
      p.id,
      { display_name: p.display_name, car_id: p.car_id },
    ])
  );

  const safeStops = (stops || []).map((s) => {
    const hosts = (stopHosts || [])
      .filter((h) => h.stop_id === s.id)
      .map((h) => profileMap.get(h.user_id)?.display_name || "Student");
    const menu = (menuItems || [])
      .filter((m) => m.stop_id === s.id)
      .map((m) => `${m.name} (${m.food_type}, ${m.dietary})`);
    return {
      day: s.day_number,
      order: s.sort_order,
      house_title:
        s.title || (hosts.length ? `${hosts.join(" & ")}'s House` : "House Stop"),
      hosts,
      planned_time: s.planned_time_label,
      duration_minutes: s.duration_minutes,
      status: s.status,
      has_coordinates: Boolean(s.lat && s.lng),
      menu,
      notes: s.notes,
    };
  });

  const safeCars = (cars || []).map((c) => {
    const head = c.head_user_id
      ? profileMap.get(c.head_user_id)?.display_name || "Unassigned"
      : "Unassigned";
    const members = (profiles || [])
      .filter((p) => p.car_id === c.id)
      .map((p) => p.display_name);
    const loc = (carLocations || []).find((l) => l.car_id === c.id);
    return {
      car_name: c.name,
      plate: c.plate_number,
      head,
      members,
      gps_active: Boolean(loc?.is_tracking),
      last_gps_update: loc?.updated_at || null,
    };
  });

  const currentUserProfile = profileMap.get(claimsData.claims.sub);

  const safeTripContext = {
    trip: settings || { app_name: "Home Tour", total_days: 3 },
    current_user: currentUserProfile?.display_name || "Batchmate",
    total_batchmates: (profiles || []).length,
    total_photos_uploaded: photoCount ?? 0,
    schedule_stops: safeStops,
    cars: safeCars,
  };

  const systemPrompt = [
    `You are the helpful, friendly AI assistant for the "${safeTripContext.trip.app_name}" batch trip web app.`,
    `Answer questions concisely using ONLY the authorized trip context below.`,
    `STRICT SECURITY RULES:`,
    `1. NEVER reveal, guess, or discuss API keys, passwords, database credentials, phone numbers, internal auth emails, pending/unapproved location requests, or private admin-only data.`,
    `2. If asked for secrets, credentials, phone numbers, or data not present in the context, politely refuse or say it is unavailable.`,
    `3. Format schedules, menus, and car lists cleanly with bullet points so they read well on mobile screens.`,
    ``,
    `AUTHORIZED TRIP DATA (JSON):`,
    JSON.stringify(safeTripContext),
  ].join("\n");

  const sanitizedMessages = messages
    .slice(-10)
    .map((m: { role?: string; content?: string }) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 1500),
    }));

  const uniqueModels = Array.from(new Set(FALLBACK_MODELS));
  let lastError = "AI service temporarily unavailable";

  for (const model of uniqueModels) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Home Tour AI Assistant",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: systemPrompt }, ...sanitizedMessages],
          max_tokens: 650,
          temperature: 0.4,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastError = errText.slice(0, 200);
        continue;
      }

      const data = await res.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (reply) {
        return NextResponse.json({ reply, model });
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Network error";
    }
  }

  return NextResponse.json({ error: lastError }, { status: 502 });
}
