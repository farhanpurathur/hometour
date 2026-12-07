import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseCoordsFromMapInput } from "@/lib/map-utils";

const ALLOWED_MAP_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "g.co",
  "maps.google.com",
  "www.google.com",
  "google.com",
]);

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();

  if (!claimsData?.claims?.sub) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const input = String(body.url || "").trim();
  if (!input) {
    return NextResponse.json({ error: "Missing map link" }, { status: 400 });
  }

  const direct = parseCoordsFromMapInput(input);
  if (direct) {
    return NextResponse.json({
      resolvedUrl: input,
      lat: direct.lat,
      lng: direct.lng,
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input);
  } catch {
    return NextResponse.json(
      { error: "Invalid URL or coordinates format" },
      { status: 400 }
    );
  }

  if (
    parsedUrl.protocol !== "https:" ||
    !ALLOWED_MAP_HOSTS.has(parsedUrl.hostname)
  ) {
    return NextResponse.json(
      {
        error:
          "Please paste a valid Google Maps link (e.g. maps.app.goo.gl/... or google.com/maps/...) or lat,lng coordinates.",
      },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(parsedUrl.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "HomeTourApp/1.0",
      },
    });
    const finalUrl = res.url || parsedUrl.toString();
    const coords = parseCoordsFromMapInput(finalUrl);
    if (coords) {
      return NextResponse.json({
        resolvedUrl: finalUrl,
        lat: coords.lat,
        lng: coords.lng,
      });
    }

    const html = await res.text();
    const htmlCoords = parseCoordsFromMapInput(html);
    if (htmlCoords) {
      return NextResponse.json({
        resolvedUrl: finalUrl,
        lat: htmlCoords.lat,
        lng: htmlCoords.lng,
      });
    }

    return NextResponse.json(
      {
        resolvedUrl: finalUrl,
        lat: null,
        lng: null,
        warning:
          "Link resolved, but exact coordinates were not found automatically. You can paste lat,lng or a full Google Maps URL.",
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Could not reach Google Maps link to resolve coordinates." },
      { status: 502 }
    );
  }
}
