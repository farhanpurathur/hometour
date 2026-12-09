import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { FOOD_ICONS } from "@/lib/food-icons";
import { STOP_ICONS } from "@/lib/stop-icons";
import { parseCoordsFromMapInput } from "@/lib/map-utils";
import type { DietaryType, FoodType } from "@/lib/types";

const FALLBACK_MODELS = [
  process.env.OPENROUTER_MODEL || "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3.5-super-vl:free",
];

const VALID_FOOD_TYPES = new Set<FoodType>([
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "drink",
  "dessert",
]);
const VALID_DIETARY = new Set<DietaryType>([
  "veg",
  "non_veg",
  "egg",
  "vegan",
  "beverage",
]);
const VALID_ICON_KEYS = new Set<string>(FOOD_ICONS.map((f) => f.key));
const VALID_STOP_ICON_KEYS = new Set<string>(STOP_ICONS.map((s) => s.key));
const VALID_STOP_STATUS = new Set(["upcoming", "current", "completed", "skipped"]);

interface AdminAction {
  type: string;
  [key: string]: unknown;
}

function extractActionBlock(rawReply: string): {
  cleanText: string;
  actions: AdminAction[];
} {
  const match = rawReply.match(/```action-json\s*([\s\S]*?)```/i);
  if (!match) {
    return { cleanText: rawReply.trim(), actions: [] };
  }
  const cleanText = rawReply.replace(match[0], "").trim();
  try {
    const parsed = JSON.parse(match[1].trim());
    const actions = Array.isArray(parsed?.actions)
      ? parsed.actions
      : Array.isArray(parsed)
      ? parsed
      : [];
    return { cleanText, actions };
  } catch {
    return { cleanText, actions: [] };
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const isAdmin = user.app_metadata?.role === "admin";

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
    locationReqRes,
  ] = await Promise.all([
    supabase
      .from("trip_settings")
      .select("app_name, batch_name, total_days, start_date, announcement")
      .eq("id", 1)
      .single(),
    supabase
      .from("stops")
      .select(
        "id, title, icon_key, day_number, sort_order, planned_time_label, duration_minutes, status, notes, lat, lng"
      )
      .order("day_number", { ascending: true })
      .order("sort_order", { ascending: true }),
    supabase.from("stop_hosts").select("stop_id, user_id"),
    supabase
      .from("profiles")
      .select(
        "id, display_name, username, phone, car_id, approved_map_url, approved_lat, approved_lng"
      ),
    supabase
      .from("menu_items")
      .select("id, stop_id, name, food_type, dietary, icon_key"),
    supabase.from("cars").select("id, name, color, plate_number, head_user_id"),
    supabase
      .from("car_locations")
      .select("car_id, lat, lng, is_tracking, updated_at"),
    supabase.from("photos").select("id", { count: "exact", head: true }),
    isAdmin
      ? supabase
          .from("location_requests")
          .select("id, user_id, map_url, lat, lng, status, created_at")
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  const profileList = (profiles || []) as Array<{
    id: string;
    display_name: string;
    username: string;
    car_id: string | null;
    phone?: string | null;
    approved_map_url?: string | null;
    approved_lat?: number | null;
    approved_lng?: number | null;
  }>;

  const profileMap = new Map(profileList.map((p) => [p.id, p]));

  const safeStops = (stops || []).map((s) => {
    const hosts = (stopHosts || [])
      .filter((h) => h.stop_id === s.id)
      .map((h) => ({
        id: h.stop_id,
        user_id: h.user_id,
        name: profileMap.get(h.user_id)?.display_name || "Student",
      }));
    const menu = (menuItems || [])
      .filter((m) => m.stop_id === s.id)
      .map((m) => ({
        id: isAdmin ? m.id : undefined,
        label: `${m.name} (${m.food_type}, ${m.dietary})`,
      }));
    return {
      stop_id: isAdmin ? s.id : undefined,
      day: s.day_number,
      order: s.sort_order,
      stop_icon: s.icon_key || "house",
      house_title:
        s.title ||
        (hosts.length
          ? `${hosts.map((h) => h.name).join(" & ")}'s House`
          : "House Stop"),
      hosts: hosts.map((h) => h.name),
      planned_time: s.planned_time_label,
      duration_minutes: s.duration_minutes,
      status: s.status,
      has_coordinates: Boolean(s.lat && s.lng),
      menu: menu.map((m) => (isAdmin ? `${m.label} [id:${m.id}]` : m.label)),
      notes: s.notes,
    };
  });

  const safeCars = (cars || []).map((c) => {
    const head = c.head_user_id
      ? profileMap.get(c.head_user_id)?.display_name || "Unassigned"
      : "Unassigned";
    const members = profileList
      .filter((p) => p.car_id === c.id)
      .map((p) => p.display_name);
    const loc = (carLocations || []).find((l) => l.car_id === c.id);
    return {
      car_id: isAdmin ? c.id : undefined,
      car_name: c.name,
      plate: c.plate_number,
      head,
      members,
      gps_active: Boolean(loc?.is_tracking),
      last_gps_update: loc?.updated_at || null,
    };
  });

  const currentUserProfile = profileMap.get(user.id);

  let systemPrompt = "";

  if (!isAdmin) {
    const userContext = {
      role: "user",
      trip: settings || { app_name: "Home Tour", total_days: 3 },
      current_user: currentUserProfile?.display_name || "Batchmate",
      total_batchmates: profileList.length,
      total_photos_uploaded: photoCount ?? 0,
      schedule_stops: safeStops,
      cars: safeCars,
    };

    systemPrompt = [
      `You are the cheerful 3D walking tour buddy AI for the "${userContext.trip.app_name}" batch trip app.`,
      `You are speaking with a regular batchmate/student (NOT the admin).`,
      `USER LIMITS & SECURITY RULES:`,
      `1. Answer questions concisely using ONLY the authorized trip context below (schedules, stops, food menus, car groups, live GPS status, and how to use user features like uploading photos or submitting home location for admin approval).`,
      `2. NEVER reveal or discuss API keys, passwords, phone numbers, internal auth emails, pending/unapproved location requests, or admin-only controls.`,
      `3. If asked to perform admin actions (approving locations, editing menus, adding/deleting users, changing schedule, creating cars), politely explain that only the Admin can make those changes.`,
      `4. Use crisp mobile-friendly bullet points and a friendly touch of humor.`,
      ``,
      `AUTHORIZED USER DATA (JSON):`,
      JSON.stringify(userContext),
    ].join("\n");
  } else {
    const pendingRequests = ((locationReqRes.data || []) as Array<{
      id: string;
      user_id: string;
      map_url: string;
      lat: number | null;
      lng: number | null;
      status: string;
    }>)
      .filter((r) => r.status === "pending")
      .map((r) => ({
        request_id: r.id,
        user_id: r.user_id,
        student: profileMap.get(r.user_id)?.display_name || "Student",
        map_url: r.map_url,
        has_coords: Boolean(r.lat && r.lng),
      }));

    const adminContext = {
      role: "admin",
      trip: settings || { app_name: "Home Tour", total_days: 3 },
      current_admin: currentUserProfile?.display_name || "Admin",
      students: profileList.map((p) => ({
        user_id: p.id,
        name: p.display_name,
        username: p.username,
        phone: p.phone || null,
        car_id: p.car_id,
        has_approved_pin: Boolean(p.approved_lat && p.approved_lng),
      })),
      pending_location_requests: pendingRequests,
      total_photos_uploaded: photoCount ?? 0,
      schedule_stops: safeStops,
      cars: safeCars,
      valid_food_icon_keys: Array.from(VALID_ICON_KEYS),
      valid_stop_icon_keys: Array.from(VALID_STOP_ICON_KEYS),
    };

    systemPrompt = [
      `You are the full-power Admin Copilot for "${adminContext.trip.app_name}" speaking directly with the single Admin (${adminContext.current_admin}).`,
      `You have full read access to batch schedules, menus, cars, student directory, and pending location requests, AND you can execute ANY Admin action directly when asked!`,
      `RULES:`,
      `1. Still NEVER reveal raw API keys, database secrets, or passwords.`,
      `2. If the Admin asks a question, answer concisely using the live Admin JSON data below.`,
      `3. If the Admin asks you to PERFORM an action (e.g., update announcement/days, approve/reject location request, add/delete menu item, create stop, join houses, update stop status/day/time, create/assign car, or create a student user), reply briefly AND append ONE fenced block tagged \`\`\`action-json at the very end with {"actions": [...]}.`,
      `4. Only use exact UUIDs from the JSON below! Supported action schemas:`,
      `- {"type":"update_trip_settings","batch_name":"string?","total_days":number?,"announcement":"string|null?"}`,
      `- {"type":"review_location_request","request_id":"uuid","decision":"approved|rejected","note":"string?"}`,
      `- {"type":"add_menu_item","stop_id":"uuid","name":"string","food_type":"breakfast|lunch|dinner|snack|drink|dessert","dietary":"veg|non_veg|egg|vegan|beverage","icon_key":"one_of_valid_food_icon_keys"}`,
      `- {"type":"delete_menu_item","menu_item_id":"uuid"}`,
      `- {"type":"update_stop","stop_id":"uuid","status":"upcoming|current|completed|skipped?","day_number":number?,"planned_time_label":"string?","title":"string?","icon_key":"one_of_valid_stop_icon_keys?","map_url":"string?","lat":number?,"lng":number?,"notes":"string?"}`,
      `- {"type":"create_stop","host_user_ids":["uuid"]?,"day_number":number,"planned_time_label":"string?","title":"string?","icon_key":"one_of_valid_stop_icon_keys?","map_url":"string?","lat":number?,"lng":number?,"duration_minutes":number?,"notes":"string?"}`,
      `- {"type":"join_house","user_id":"uuid","stop_id":"uuid"}`,
      `- {"type":"create_car","name":"string","plate_number":"string?","color":"#hex?","head_user_id":"uuid?"}`,
      `- {"type":"assign_car","car_id":"uuid","head_user_id":"uuid?","add_member_ids":["uuid"]?}`,
      `- {"type":"create_user","username":"string","display_name":"string","password":"string(6+ chars)","phone":"string?"}`,
      ``,
      `LIVE ADMIN DATA (JSON):`,
      JSON.stringify(adminContext),
    ].join("\n");
  }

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
          messages: [
            { role: "system", content: systemPrompt },
            ...sanitizedMessages,
          ],
          max_tokens: 750,
          temperature: 0.35,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastError = errText.slice(0, 200);
        continue;
      }

      const data = await res.json();
      const rawReply = data?.choices?.[0]?.message?.content as
        | string
        | undefined;
      if (!rawReply) continue;

      if (!isAdmin) {
        // Strip any accidental action-json blocks if a non-admin prompt somehow tried
        const { cleanText } = extractActionBlock(rawReply);
        return NextResponse.json({
          reply: cleanText,
          didMutate: false,
          model,
        });
      }

      const { cleanText, actions } = extractActionBlock(rawReply);
      const executionLogs: string[] = [];
      let didMutate = false;

      if (actions.length > 0) {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        for (const act of actions.slice(0, 6)) {
          try {
            if (act.type === "update_trip_settings") {
              const patch: Record<string, unknown> = {};
              if (typeof act.batch_name === "string" && act.batch_name.trim())
                patch.batch_name = act.batch_name.trim();
              if (typeof act.total_days === "number")
                patch.total_days = Math.max(1, Math.min(30, act.total_days));
              if (act.announcement !== undefined)
                patch.announcement = act.announcement
                  ? String(act.announcement).trim()
                  : null;
              if (Object.keys(patch).length > 0) {
                const { error } = await supabase
                  .from("trip_settings")
                  .update(patch)
                  .eq("id", 1);
                if (error) throw error;
                didMutate = true;
                executionLogs.push("✅ Updated trip settings.");
              }
            } else if (act.type === "review_location_request") {
              const reqId = String(act.request_id || "");
              const decision =
                act.decision === "rejected" ? "rejected" : "approved";
              const { data: reqRow, error: rFetchErr } = await supabase
                .from("location_requests")
                .select("*")
                .eq("id", reqId)
                .single();
              if (rFetchErr || !reqRow)
                throw new Error("Location request not found");

              if (decision === "approved") {
                let lat = reqRow.lat as number | null;
                let lng = reqRow.lng as number | null;
                if (lat == null || lng == null) {
                  const parsed = parseCoordsFromMapInput(reqRow.map_url);
                  lat = parsed?.lat ?? null;
                  lng = parsed?.lng ?? null;
                }
                await supabase
                  .from("profiles")
                  .update({
                    approved_map_url: reqRow.map_url,
                    approved_lat: lat,
                    approved_lng: lng,
                  })
                  .eq("id", reqRow.user_id);

                const hostEntry = (stopHosts || []).find(
                  (h) => h.user_id === reqRow.user_id
                );
                if (hostEntry) {
                  await supabase
                    .from("stops")
                    .update({ map_url: reqRow.map_url, lat, lng })
                    .eq("id", hostEntry.stop_id);
                }
              }

              await supabase
                .from("location_requests")
                .update({
                  status: decision,
                  admin_note: act.note ? String(act.note) : null,
                  reviewed_by: user.id,
                  reviewed_at: new Date().toISOString(),
                })
                .eq("id", reqId);

              didMutate = true;
              executionLogs.push(
                `✅ Location request ${decision} for ${
                  profileMap.get(reqRow.user_id)?.display_name || "student"
                }.`
              );
            } else if (act.type === "add_menu_item") {
              const stopId = String(act.stop_id || "");
              const name = String(act.name || "").trim();
              const foodType = VALID_FOOD_TYPES.has(act.food_type as FoodType)
                ? (act.food_type as FoodType)
                : "snack";
              const dietary = VALID_DIETARY.has(act.dietary as DietaryType)
                ? (act.dietary as DietaryType)
                : "veg";
              const iconKey = VALID_ICON_KEYS.has(String(act.icon_key || ""))
                ? String(act.icon_key)
                : "utensils";
              if (!stopId || !name) throw new Error("Missing stop_id or food name");
              const { error } = await supabase.from("menu_items").insert({
                stop_id: stopId,
                name,
                food_type: foodType,
                dietary,
                icon_key: iconKey,
                sort_order:
                  (menuItems || []).filter((m) => m.stop_id === stopId).length + 1,
              });
              if (error) throw error;
              didMutate = true;
              executionLogs.push(`✅ Added "${name}" to stop menu.`);
            } else if (act.type === "delete_menu_item") {
              const id = String(act.menu_item_id || "");
              if (!id) throw new Error("Missing menu_item_id");
              const { error } = await supabase
                .from("menu_items")
                .delete()
                .eq("id", id);
              if (error) throw error;
              didMutate = true;
              executionLogs.push("✅ Removed menu item.");
            } else if (act.type === "update_stop") {
              const stopId = String(act.stop_id || "");
              if (!stopId) throw new Error("Missing stop_id");
              const patch: Record<string, unknown> = {};
              if (
                typeof act.status === "string" &&
                VALID_STOP_STATUS.has(act.status)
              )
                patch.status = act.status;
              if (typeof act.day_number === "number")
                patch.day_number = Math.max(1, act.day_number);
              if (act.planned_time_label !== undefined)
                patch.planned_time_label = act.planned_time_label
                  ? String(act.planned_time_label)
                  : null;
              if (act.title !== undefined)
                patch.title = act.title ? String(act.title) : null;
              if (
                typeof act.icon_key === "string" &&
                VALID_STOP_ICON_KEYS.has(act.icon_key)
              )
                patch.icon_key = act.icon_key;
              if (typeof act.map_url === "string" && act.map_url.trim()) {
                patch.map_url = act.map_url.trim();
                const parsed = parseCoordsFromMapInput(act.map_url);
                if (parsed) {
                  patch.lat = parsed.lat;
                  patch.lng = parsed.lng;
                }
              }
              if (typeof act.lat === "number") patch.lat = act.lat;
              if (typeof act.lng === "number") patch.lng = act.lng;
              if (act.notes !== undefined)
                patch.notes = act.notes ? String(act.notes) : null;
              const { error } = await supabase
                .from("stops")
                .update(patch)
                .eq("id", stopId);
              if (error) throw error;
              didMutate = true;
              executionLogs.push("✅ Updated stop.");
            } else if (act.type === "create_stop") {
              const hostIds = Array.isArray(act.host_user_ids)
                ? act.host_user_ids.map(String)
                : [];
              const dayNum =
                typeof act.day_number === "number"
                  ? Math.max(1, act.day_number)
                  : 1;
              const nextOrder =
                (stops || []).filter((s) => s.day_number === dayNum).length + 1;
              const hostWithCoords = hostIds
                .map((id) => profileMap.get(id))
                .find((p) => p?.approved_lat != null && p?.approved_lng != null);

              const stopIconKey =
                typeof act.icon_key === "string" &&
                VALID_STOP_ICON_KEYS.has(act.icon_key)
                  ? act.icon_key
                  : "house";
              const rawMapUrl =
                typeof act.map_url === "string" && act.map_url.trim()
                  ? act.map_url.trim()
                  : null;
              const parsedLoc = rawMapUrl
                ? parseCoordsFromMapInput(rawMapUrl)
                : null;
              const finalLat =
                typeof act.lat === "number"
                  ? act.lat
                  : parsedLoc?.lat ?? hostWithCoords?.approved_lat ?? null;
              const finalLng =
                typeof act.lng === "number"
                  ? act.lng
                  : parsedLoc?.lng ?? hostWithCoords?.approved_lng ?? null;

              const { data: createdStop, error: sErr } = await supabase
                .from("stops")
                .insert({
                  title: act.title ? String(act.title) : null,
                  icon_key: stopIconKey,
                  day_number: dayNum,
                  sort_order: nextOrder,
                  map_url: rawMapUrl ?? hostWithCoords?.approved_map_url ?? null,
                  lat: finalLat,
                  lng: finalLng,
                  planned_time_label: act.planned_time_label
                    ? String(act.planned_time_label)
                    : null,
                  duration_minutes:
                    typeof act.duration_minutes === "number"
                      ? act.duration_minutes
                      : 45,
                  notes: act.notes ? String(act.notes) : null,
                })
                .select("*")
                .single();
              if (sErr || !createdStop) throw sErr;

              if (hostIds.length > 0) {
                await supabase
                  .from("stop_hosts")
                  .delete()
                  .in("user_id", hostIds);
                await supabase.from("stop_hosts").insert(
                  hostIds.map((uid) => ({
                    stop_id: createdStop.id,
                    user_id: uid,
                  }))
                );
              }
              didMutate = true;
              executionLogs.push("✅ Created house stop in schedule.");
            } else if (act.type === "join_house") {
              const uid = String(act.user_id || "");
              const stopId = String(act.stop_id || "");
              if (!uid || !stopId) throw new Error("Missing user_id or stop_id");
              await supabase.from("stop_hosts").delete().eq("user_id", uid);
              const { error } = await supabase
                .from("stop_hosts")
                .insert({ stop_id: stopId, user_id: uid });
              if (error) throw error;
              didMutate = true;
              executionLogs.push("✅ Joined student into house stop.");
            } else if (act.type === "create_car") {
              const name = String(act.name || "").trim();
              if (!name) throw new Error("Missing car name");
              const headId = act.head_user_id ? String(act.head_user_id) : null;
              const { data: car, error } = await supabase
                .from("cars")
                .insert({
                  name,
                  plate_number: act.plate_number
                    ? String(act.plate_number)
                    : null,
                  color: act.color ? String(act.color) : "#2563eb",
                  head_user_id: headId,
                })
                .select("*")
                .single();
              if (error || !car) throw error;
              if (headId) {
                await supabase
                  .from("profiles")
                  .update({ car_id: car.id })
                  .eq("id", headId);
              }
              didMutate = true;
              executionLogs.push(`✅ Created car "${name}".`);
            } else if (act.type === "assign_car") {
              const carId = String(act.car_id || "");
              if (!carId) throw new Error("Missing car_id");
              if (act.head_user_id) {
                await supabase
                  .from("cars")
                  .update({ head_user_id: String(act.head_user_id) })
                  .eq("id", carId);
                await supabase
                  .from("profiles")
                  .update({ car_id: carId })
                  .eq("id", String(act.head_user_id));
              }
              if (Array.isArray(act.add_member_ids) && act.add_member_ids.length > 0) {
                await supabase
                  .from("profiles")
                  .update({ car_id: carId })
                  .in("id", act.add_member_ids.map(String));
              }
              didMutate = true;
              executionLogs.push("✅ Updated car assignments.");
            } else if (act.type === "create_user") {
              if (!session?.access_token) throw new Error("No session token");
              const edgeRes = await fetch(
                `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/admin-users`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                  },
                  body: JSON.stringify({
                    action: "create_user",
                    username: String(act.username || "").trim(),
                    display_name: String(
                      act.display_name || act.username || ""
                    ).trim(),
                    password: String(act.password || ""),
                    phone: act.phone ? String(act.phone).trim() : null,
                  }),
                }
              );
              const edgeData = await edgeRes.json();
              if (!edgeRes.ok)
                throw new Error(edgeData.error || "User creation failed");
              didMutate = true;
              executionLogs.push(
                `✅ Created student user @${String(act.username)}.`
              );
            }
          } catch (actErr) {
            executionLogs.push(
              `❌ ${act.type} failed: ${
                actErr instanceof Error ? actErr.message : "Error"
              }`
            );
          }
        }
      }

      const finalReply =
        executionLogs.length > 0
          ? `${cleanText ? `${cleanText}\n\n` : ""}${executionLogs.join("\n")}`
          : cleanText;

      return NextResponse.json({
        reply: finalReply,
        didMutate,
        model,
      });
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Network error";
    }
  }

  return NextResponse.json({ error: lastError }, { status: 502 });
}