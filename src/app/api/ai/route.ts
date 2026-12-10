import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { FOOD_ICONS } from "@/lib/food-icons";
import { STOP_ICONS } from "@/lib/stop-icons";
import { parseCoordsFromMapInput } from "@/lib/map-utils";
import type { DietaryType, FoodType } from "@/lib/types";

interface ModelSpec {
  id: string;
  disableReasoning: boolean;
  maxTokens?: number;
}

const MODEL_CANDIDATES: ModelSpec[] = [
  { id: "nvidia/nemotron-3.5-lightning:free", disableReasoning: true },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", disableReasoning: true },
  { id: "nvidia/nemotron-3.5-super-vl:free", disableReasoning: true },
  { id: "openrouter/free", disableReasoning: true },
  ...(process.env.OPENROUTER_MODEL &&
  process.env.OPENROUTER_MODEL !== "nvidia/nemotron-3.5-lightning:free"
    ? [{ id: process.env.OPENROUTER_MODEL, disableReasoning: true }]
    : []),
  { id: "google/gemma-4-26b-a4b-it:free", disableReasoning: true },
  { id: "google/gemma-4-31b-it:free", disableReasoning: true },
  { id: "meta/muse-ember-1.1:free", disableReasoning: false, maxTokens: 900 },
  { id: "liquid/lfm-3-1.7b:free", disableReasoning: false, maxTokens: 900 },
];

// Short-lived per-instance cooldown so rate-limited models are skipped immediately
const rateLimitedUntil = new Map<string, number>();

function formatUpstreamError(status: number, rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string; metadata?: { raw?: string } };
    };
    const rawMsg = parsed?.error?.metadata?.raw || parsed?.error?.message || "";
    if (status === 429 || rawMsg.toLowerCase().includes("rate-limited")) {
      return "All AI models are briefly busy right now. Please try again in a few seconds.";
    }
    if (rawMsg) return rawMsg.slice(0, 180);
  } catch {
    // Non-JSON error body
  }
  if (status === 429) {
    return "All AI models are briefly busy right now. Please try again in a few seconds.";
  }
  return "AI service is temporarily unavailable. Please try again shortly.";
}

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

function stripActionPreview(rawReply: string): string {
  const actionIdx = rawReply.search(/```action-json/i);
  let visible = actionIdx >= 0 ? rawReply.slice(0, actionIdx) : rawReply;
  visible = visible.replace(/`{1,3}(?:a(?:c(?:t(?:i(?:o(?:n(?:-j(?:s(?:o(?:n)?)?)?)?)?)?)?)?)?)?$/i, "");
  return visible.trimEnd();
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

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // Stream closed by client
        }
      };

      try {
        emit({
          type: "stage",
          stage: "checking",
          label: "Checking",
          detail: "Querying live trip schedule, GPS convoy, and menus...",
          progress: 16,
        });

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
          myProfileLocRes,
          myLatestReqRes,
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
          isAdmin
            ? supabase
                .from("profiles")
                .select(
                  "id, display_name, username, phone, car_id, approved_map_url, approved_lat, approved_lng"
                )
            : supabase
                .from("profiles")
                .select("id, display_name, car_id"),
          supabase
            .from("menu_items")
            .select("id, stop_id, name, food_type, dietary, icon_key"),
          supabase
            .from("cars")
            .select("id, name, color, plate_number, head_user_id"),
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
          !isAdmin
            ? supabase
                .from("profiles")
                .select("approved_map_url, approved_lat, approved_lng")
                .eq("id", user.id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          !isAdmin
            ? supabase
                .from("location_requests")
                .select("status, admin_note, created_at")
                .eq("user_id", user.id)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        const profileList = (profiles || []) as Array<{
          id: string;
          display_name: string;
          username?: string;
          car_id: string | null;
          phone?: string | null;
          approved_map_url?: string | null;
          approved_lat?: number | null;
          approved_lng?: number | null;
        }>;

        const profileMap = new Map(profileList.map((p) => [p.id, p]));
        const stopsCount = (stops || []).length;
        const menuCount = (menuItems || []).length;
        const activeGpsCount = (carLocations || []).filter((l) => l.is_tracking).length;
        const pendingReqRaw = (locationReqRes.data || []) as Array<{
          id: string;
          user_id: string;
          map_url: string;
          lat: number | null;
          lng: number | null;
          status: string;
        }>;
        const pendingReqCount = pendingReqRaw.filter((r) => r.status === "pending").length;

        emit({
          type: "stage",
          stage: "found",
          label: "Found",
          detail: isAdmin
            ? `Found ${stopsCount} stops, ${menuCount} dishes, ${(cars || []).length} cars, ${pendingReqCount} pending requests`
            : `Found ${stopsCount} stops, ${menuCount} dishes & ${activeGpsCount}/${(cars || []).length} live cars`,
          progress: 42,
        });

        const safeStops = (stops || []).map((s) => {
          const hosts = (stopHosts || [])
            .filter((h) => h.stop_id === s.id)
            .map((h) => ({
              user_id: h.user_id,
              name: profileMap.get(h.user_id)?.display_name || "Student",
            }));
          const menu = (menuItems || [])
            .filter((m) => m.stop_id === s.id)
            .map((m) => ({
              id: isAdmin ? m.id : undefined,
              label: `${m.name} (${m.food_type}, ${m.dietary})`,
            }));
          const entry: Record<string, unknown> = {
            day: s.day_number,
            order: s.sort_order,
            icon: s.icon_key || "house",
            title:
              s.title ||
              (hosts.length
                ? `${hosts.map((h) => h.name).join(" & ")}'s House`
                : "House Stop"),
            hosts: hosts.map((h) => h.name),
            time: s.planned_time_label,
            mins: s.duration_minutes,
            status: s.status,
            ...(isAdmin ? { pinned: s.lat != null && s.lng != null } : {}),
          };
          if (isAdmin) entry.stop_id = s.id;
          if (menu.length > 0) {
            entry.menu = menu.map((m) => (isAdmin ? `${m.label} [id:${m.id}]` : m.label));
          }
          if (s.notes) entry.notes = s.notes;
          return entry;
        });

        const safeCars = (cars || []).map((c) => {
          const head = c.head_user_id
            ? profileMap.get(c.head_user_id)?.display_name || "Unassigned"
            : "Unassigned";
          const members = profileList
            .filter((p) => p.car_id === c.id)
            .map((p) => p.display_name);
          const loc = (carLocations || []).find((l) => l.car_id === c.id);
          const carEntry: Record<string, unknown> = {
            name: c.name,
            head,
            members,
            gps_active: Boolean(loc?.is_tracking),
          };
          if (isAdmin) carEntry.car_id = c.id;
          if (c.plate_number) carEntry.plate = c.plate_number;
          if (loc?.updated_at) carEntry.last_gps = loc.updated_at;
          return carEntry;
        });

        const currentUserProfile = profileMap.get(user.id);

        let systemPrompt = "";

        if (!isAdmin) {
          const myCar = currentUserProfile?.car_id
            ? (cars || []).find((c) => c.id === currentUserProfile.car_id)?.name || null
            : null;
          const myLoc = myProfileLocRes?.data as {
            approved_map_url?: string | null;
            approved_lat?: number | null;
            approved_lng?: number | null;
          } | null;
          const myLatestReq = myLatestReqRes?.data as {
            status?: string;
            admin_note?: string | null;
          } | null;

          const userContext = {
            role: "user",
            trip: settings || { app_name: "Home Tour", total_days: 3 },
            current_user: {
              name: currentUserProfile?.display_name || "Batchmate",
              car: myCar,
              my_location_link_saved: Boolean(myLoc?.approved_map_url?.trim()),
              my_pin_ready:
                myLoc?.approved_lat != null && myLoc?.approved_lng != null,
              my_latest_location_request: myLatestReq
                ? {
                    status: myLatestReq.status,
                    ...(myLatestReq.admin_note ? { note: myLatestReq.admin_note } : {}),
                  }
                : null,
            },
            total_batchmates: profileList.length,
            total_photos_uploaded: photoCount ?? 0,
            schedule_stops: safeStops,
            cars: safeCars,
          };

          systemPrompt = [
            `You are the cheerful, accurate 3D Tour Buddy AI for "${userContext.trip.app_name}".`,
            `You are speaking with a STANDARD USER / STUDENT (${userContext.current_user.name}), NOT an Admin.`,
            `STRICT ROLE & ACCURACY RULES:`,
            `1. Answer directly, accurately, and concisely using ONLY the JSON data below. Never invent or guess names, times, dishes, or statuses.`,
            `2. READ-ONLY USER ACCESS: You CANNOT modify stops, menus, cars, trip settings, users, or location requests, and you MUST NEVER output \`\`\`action-json blocks.`,
            `3. RESTRICTED ADMIN DATA: You do NOT have access to (and MUST NEVER reveal or fabricate) other students' phone numbers, usernames, passwords, personal map links, who has or hasn't submitted Google Maps locations, pending location requests of others, or API keys/secrets.`,
            `4. If the user asks to perform an admin action OR asks for restricted student/admin data (such as who didn't enter Google Map links, student phone numbers, or pending requests), politely refuse and say that only an Admin can access or do that.`,
            `5. You CAN tell the user about their own \`current_user\` car and own location approval status, plus public trip schedule, stops, menus, and live car GPS info.`,
            `DATA:`,
            JSON.stringify(userContext),
          ].join("\n");
        } else {
          const pendingRequests = pendingReqRaw
            .filter((r) => r.status === "pending")
            .map((r) => ({
              request_id: r.id,
              user_id: r.user_id,
              student: profileMap.get(r.user_id)?.display_name || "Student",
              map_url: r.map_url,
              has_coords: r.lat != null && r.lng != null,
            }));

          const pendingUserIdSet = new Set(
            pendingReqRaw.filter((r) => r.status === "pending").map((r) => r.user_id)
          );
          const carNameById = new Map((cars || []).map((c) => [c.id, c.name]));

          const studentRecords = profileList.map((p) => {
            const hasMapLink = Boolean(p.approved_map_url?.trim());
            const hasPin = p.approved_lat != null && p.approved_lng != null;
            return {
              user_id: p.id,
              name: p.display_name,
              username: p.username || "",
              car: p.car_id ? carNameById.get(p.car_id) || "Assigned" : null,
              car_id: p.car_id,
              has_map_link: hasMapLink,
              has_pin: hasPin,
              pinned: hasPin,
              pending_request: pendingUserIdSet.has(p.id),
              ...(p.phone ? { phone: p.phone } : {}),
            };
          });

          const adminSummary = {
            total_students: studentRecords.length,
            students_without_gmap_link: studentRecords
              .filter((s) => !s.has_map_link && !s.has_pin)
              .map((s) => s.name),
            students_with_link_but_missing_pin: studentRecords
              .filter((s) => s.has_map_link && !s.has_pin)
              .map((s) => s.name),
            students_with_pending_request: studentRecords
              .filter((s) => s.pending_request)
              .map((s) => s.name),
            unassigned_car_students: studentRecords
              .filter((s) => !s.car_id)
              .map((s) => s.name),
            stops_missing_pin: safeStops
              .filter((s) => !s.pinned)
              .map((s) => String(s.title)),
            stops_missing_menu: safeStops
              .filter((s) => !Array.isArray(s.menu) || s.menu.length === 0)
              .map((s) => String(s.title)),
          };

          const adminContext = {
            role: "admin",
            trip: settings || { app_name: "Home Tour", total_days: 3 },
            current_admin: currentUserProfile?.display_name || "Admin",
            summary: adminSummary,
            students: studentRecords,
            pending_location_requests: pendingRequests,
            total_photos_uploaded: photoCount ?? 0,
            schedule_stops: safeStops,
            cars: safeCars,
            valid_food_icon_keys: Array.from(VALID_ICON_KEYS),
            valid_stop_icon_keys: Array.from(VALID_STOP_ICON_KEYS),
          };

          systemPrompt = [
            `You are the fast, high-precision Admin Copilot for "${adminContext.trip.app_name}" speaking with Admin (${adminContext.current_admin}).`,
            `RULES:`,
            `1. NEVER reveal raw API keys, secrets, or passwords.`,
            `2. Answer concisely and with 100% accuracy using ONLY the live Admin JSON data below (check \`summary\` first for counts and exact name lists — never invent, omit, or guess names or IDs).`,
            `3. To PERFORM an admin action, reply briefly AND append ONE fenced block \`\`\`action-json at the very end with {"actions":[...]}.`,
            `4. Use ONLY exact UUIDs from the JSON below. Schemas:`,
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
            `DATA:`,
            JSON.stringify(adminContext),
          ].join("\n");
        }

        const sanitizedMessages = messages
          .slice(-8)
          .map((m: { role?: string; content?: string }) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content: String(m.content || "").slice(0, 1500),
          }));

        emit({
          type: "stage",
          stage: "analyzing",
          label: "Analyzing",
          detail: "Synthesizing query with live trip context...",
          progress: 58,
        });

        const nowTs = Date.now();
        const dedupedSpecs: ModelSpec[] = [];
        const seenIds = new Set<string>();
        for (const spec of MODEL_CANDIDATES) {
          if (!spec.id || seenIds.has(spec.id)) continue;
          seenIds.add(spec.id);
          dedupedSpecs.push(spec);
        }

        const readySpecs = dedupedSpecs.filter(
          (s) => (rateLimitedUntil.get(s.id) ?? 0) <= nowTs
        );
        const specsToTry = readySpecs.length > 0 ? readySpecs : dedupedSpecs;

        let lastError = "AI service is temporarily unavailable. Please try again shortly.";

        for (const spec of specsToTry) {
          const model = spec.id;
          const timeoutController = new AbortController();
          const connectTimer = setTimeout(() => timeoutController.abort(), 7000);
          try {
            const payloadBody: Record<string, unknown> = {
              model,
              messages: [
                { role: "system", content: systemPrompt },
                ...sanitizedMessages,
              ],
              max_tokens: spec.maxTokens ?? 550,
              temperature: 0.15,
              stream: true,
            };
            if (spec.disableReasoning) {
              payloadBody.reasoning = { enabled: false };
            }

            const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
              method: "POST",
              signal: timeoutController.signal,
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                "X-Title": "Home Tour AI Assistant",
              },
              body: JSON.stringify(payloadBody),
            });

            if (!res.ok || !res.body) {
              clearTimeout(connectTimer);
              const errText = await res.text().catch(() => "");
              if (res.status === 429) {
                rateLimitedUntil.set(model, Date.now() + 60_000);
              }
              lastError = formatUpstreamError(res.status, errText);
              emit({
                type: "stage",
                stage: "analyzing",
                label: "Analyzing",
                detail: "Switching to fast backup model...",
                progress: 56,
              });
              continue;
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = "";
            let rawReply = "";
            let sentStructuringStage = false;
            let lastEmitAt = 0;

            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                sseBuffer += decoder.decode(value, { stream: true });

                const lines = sseBuffer.split("\n");
                sseBuffer = lines.pop() ?? "";

                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed || trimmed.startsWith(":")) continue;
                  if (!trimmed.startsWith("data:")) continue;
                  const payload = trimmed.slice(5).trim();
                  if (payload === "[DONE]") continue;

                  try {
                    const parsed = JSON.parse(payload) as {
                      choices?: Array<{ delta?: { content?: string } }>;
                    };
                    const piece = parsed?.choices?.[0]?.delta?.content;
                    if (!piece) continue;
                    rawReply += piece;

                    if (!sentStructuringStage) {
                      sentStructuringStage = true;
                      clearTimeout(connectTimer);
                      emit({
                        type: "stage",
                        stage: "structuring",
                        label: "Structuring",
                        detail: "Structuring crisp mobile-friendly answer...",
                        progress: 74,
                      });
                    }

                    const now = Date.now();
                    if (now - lastEmitAt >= 65) {
                      lastEmitAt = now;
                      const visible = stripActionPreview(rawReply);
                      if (visible) {
                        emit({
                          type: "delta",
                          content: visible,
                          progress: Math.min(90, 74 + Math.floor(visible.length / 28)),
                        });
                      }
                    }
                  } catch {
                    // Ignore partial SSE JSON chunk
                  }
                }
              }
            } finally {
              clearTimeout(connectTimer);
            }

            if (!rawReply.trim()) continue;

            if (!isAdmin) {
              const { cleanText } = extractActionBlock(rawReply);
              emit({
                type: "stage",
                stage: "done",
                label: "Ready",
                detail: "Verified against live trip database",
                progress: 100,
              });
              emit({
                type: "done",
                reply: cleanText,
                didMutate: false,
                model,
              });
              return;
            }

            const { cleanText, actions } = extractActionBlock(rawReply);
            const executionLogs: string[] = [];
            let didMutate = false;

            if (actions.length > 0) {
              emit({
                type: "stage",
                stage: "executing",
                label: "Executing",
                detail: `Applying ${actions.length} admin update${actions.length > 1 ? "s" : ""}...`,
                progress: 93,
              });
            }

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

                const hostStopIds = (stopHosts || [])
                  .filter((h) => h.user_id === reqRow.user_id)
                  .map((h) => h.stop_id);
                if (hostStopIds.length > 0) {
                  await supabase
                    .from("stops")
                    .update({ map_url: reqRow.map_url, lat, lng })
                    .in("id", hostStopIds);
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

            emit({
              type: "stage",
              stage: "done",
              label: "Ready",
              detail: didMutate ? "Updates saved & response ready" : "Response ready",
              progress: 100,
            });
            emit({
              type: "done",
              reply: finalReply,
              didMutate,
              model,
            });
            return;
          } catch (e) {
            clearTimeout(connectTimer);
            lastError =
              e instanceof Error && e.name === "AbortError"
                ? "Model timed out, switching..."
                : e instanceof Error
                ? e.message
                : "Network error";
          }
        }

        emit({ type: "error", error: lastError });
      } catch (outerErr) {
        emit({
          type: "error",
          error:
            outerErr instanceof Error
              ? outerErr.message
              : "AI service temporarily unavailable",
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
