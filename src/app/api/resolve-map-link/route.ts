import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidCoords, parseCoordsFromMapInput, type ParsedCoords } from "@/lib/map-utils";

const EXACT_ALLOWED_MAP_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "g.co",
  "share.google",
  "maps.google.com",
  "www.google.com",
  "google.com",
]);

const GOOGLE_TLD_HOST_RE =
  /^(?:www\.|maps\.)?google\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2,3})$/i;

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "en-IN,en;q=0.9",
};

function isAllowedMapHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return EXACT_ALLOWED_MAP_HOSTS.has(lower) || GOOGLE_TLD_HOST_RE.test(lower);
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function unwrapConsentUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase().startsWith("consent.google.")) {
      const cont = u.searchParams.get("continue");
      if (cont) {
        const target = new URL(cont);
        if (target.protocol === "https:" && isAllowedMapHost(target.hostname)) {
          return target.toString();
        }
      }
    }
  } catch {
    // Ignore malformed URLs
  }
  return rawUrl;
}

function extractCoordsFromPreviewPayload(text: string): ParsedCoords | null {
  // Google Maps internal place/search JSON encodes the exact place pin as [null,null,lat,lng]
  const pinMatch = text.match(/\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/);
  if (pinMatch) {
    const lat = parseFloat(pinMatch[1]);
    const lng = parseFloat(pinMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // Fallback inside preview payload: embedded preview/place URL containing @lat,lng
  const embeddedUrlMatch = text.match(
    /https?:\/\/(?:www\.)?google\.[^"\\]+\/maps\/[^"\\]+/i
  );
  if (embeddedUrlMatch) {
    const cleaned = embeddedUrlMatch[0].replace(/\\u003d/g, "=").replace(/\\u0026/g, "&");
    const parsed = parseCoordsFromMapInput(cleaned);
    if (parsed) return parsed;
  }

  return null;
}

function extractPlaceQueryFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const q = u.searchParams.get("q") || u.searchParams.get("query");
    if (q && q.trim()) return q.trim();

    const pathMatch = u.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/i);
    if (pathMatch?.[1]) {
      return decodeURIComponent(pathMatch[1].replace(/\+/g, " ")).trim();
    }
  } catch {
    // Ignore invalid URL
  }
  return null;
}

async function resolveCoordsFromHtmlAndGoogle(
  html: string,
  finalUrl: string
): Promise<{ coords: ParsedCoords | null; resolvedUrl: string }> {
  // 1. Check canonical, og:url, or meta refresh redirects in HTML
  const metaUrlPatterns = [
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"';\s]+)/i,
  ];
  for (const re of metaUrlPatterns) {
    const match = html.match(re);
    if (match?.[1]) {
      const candidateUrl = decodeHtmlEntities(match[1]);
      const parsed = parseCoordsFromMapInput(candidateUrl);
      if (parsed) {
        return { coords: parsed, resolvedUrl: candidateUrl };
      }
    }
  }

  // 2. Follow Google Maps preload /maps/preview/place?... JSON endpoint
  //    (resolves place IDs, ftids, cids, and Plus Codes accurately regardless of server IP)
  const preloadMatch = html.match(
    /href=["'](\/maps\/preview\/place\?[^"']+)["']/i
  );
  if (preloadMatch?.[1]) {
    try {
      const previewUrl = `https://www.google.com${decodeHtmlEntities(
        preloadMatch[1]
      )}`;
      const previewRes = await fetch(previewUrl, {
        method: "GET",
        headers: BROWSER_HEADERS,
      });
      if (previewRes.ok) {
        const previewText = await previewRes.text();
        const previewCoords = extractCoordsFromPreviewPayload(previewText);
        if (previewCoords) {
          return { coords: previewCoords, resolvedUrl: finalUrl };
        }
      }
    } catch {
      // Continue to other extraction strategies
    }
  }

  // 3. Explicit unescaped !3dLAT!4dLNG data pin in HTML (only emitted for specific places)
  const dataPinMatch = html.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (dataPinMatch) {
    const lat = parseFloat(dataPinMatch[1]);
    const lng = parseFloat(dataPinMatch[2]);
    if (isValidCoords(lat, lng)) {
      return { coords: { lat, lng }, resolvedUrl: finalUrl };
    }
  }

  // 4. Staticmap og:image ONLY when it contains explicit markers= OR og:title is a real place.
  //    IMPORTANT: When Google returns a generic shell (og:title === "Google Maps"), staticmap
  //    center= reflects the server's IP geolocation (e.g. North America on Vercel), NOT the link!
  const ogTitleMatch = html.match(
    /<meta[^>]+(?:property=["']og:title["'][^>]+content=["']([^"']*)["']|content=["']([^"']*)["'][^>]+property=["']og:title["'])/i
  );
  const ogTitle = decodeHtmlEntities(
    (ogTitleMatch?.[1] ?? ogTitleMatch?.[2] ?? "").trim()
  );
  const isGenericGoogleMapsTitle =
    !ogTitle || ogTitle.toLowerCase() === "google maps";

  const staticMapMatch = html.match(
    /https:\/\/maps\.google\.com\/maps\/api\/staticmap\?[^"'\s<>]+/i
  );
  if (staticMapMatch?.[0]) {
    const staticUrl = decodeHtmlEntities(staticMapMatch[0]);
    const markersMatch = staticUrl.match(
      /[?&]markers=(?:[^&]*%7C|\|)?(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i
    );
    if (markersMatch) {
      const lat = parseFloat(markersMatch[1]);
      const lng = parseFloat(markersMatch[2]);
      if (isValidCoords(lat, lng)) {
        return { coords: { lat, lng }, resolvedUrl: finalUrl };
      }
    }
    if (!isGenericGoogleMapsTitle) {
      const staticCoords = parseCoordsFromMapInput(staticUrl);
      if (staticCoords) {
        return { coords: staticCoords, resolvedUrl: finalUrl };
      }
    }
  }

  // 5. Fallback for /maps/search/<query>, /maps/place/<name>, or ?q=<query> URLs without coords
  const placeQuery = extractPlaceQueryFromUrl(finalUrl);
  if (placeQuery) {
    try {
      const searchUrl = `https://www.google.com/search?tbm=map&hl=en&gl=in&q=${encodeURIComponent(
        placeQuery
      )}`;
      const searchRes = await fetch(searchUrl, {
        method: "GET",
        headers: BROWSER_HEADERS,
      });
      if (searchRes.ok) {
        const searchText = await searchRes.text();
        const searchCoords = extractCoordsFromPreviewPayload(searchText);
        if (searchCoords) {
          return { coords: searchCoords, resolvedUrl: finalUrl };
        }
      }
    } catch {
      // Ignore network errors and return null coords below
    }
  }

  return { coords: null, resolvedUrl: finalUrl };
}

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

  // First try direct coordinate parsing
  const direct = parseCoordsFromMapInput(input);
  if (direct) {
    return NextResponse.json({
      resolvedUrl: input,
      lat: direct.lat,
      lng: direct.lng,
    });
  }

  // Validate HTTPS Google Maps domain before following redirect
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input);
  } catch {
    return NextResponse.json(
      { error: "Invalid URL or coordinates format" },
      { status: 400 }
    );
  }

  if (parsedUrl.protocol !== "https:" || !isAllowedMapHost(parsedUrl.hostname)) {
    return NextResponse.json(
      {
        error:
          "Please paste a valid Google Maps link (e.g. maps.app.goo.gl/... or google.com/maps/...) or lat,lng coordinates.",
      },
      { status: 400 }
    );
  }

  try {
    let res = await fetch(parsedUrl.toString(), {
      method: "GET",
      redirect: "follow",
      headers: BROWSER_HEADERS,
    });
    let finalUrl = unwrapConsentUrl(res.url || parsedUrl.toString());

    // If we unwrapped consent.google.com, check direct coords or re-fetch the target URL
    if (finalUrl !== (res.url || parsedUrl.toString())) {
      const unwrappedCoords = parseCoordsFromMapInput(finalUrl);
      if (unwrappedCoords) {
        return NextResponse.json({
          resolvedUrl: finalUrl,
          lat: unwrappedCoords.lat,
          lng: unwrappedCoords.lng,
        });
      }
      res = await fetch(finalUrl, {
        method: "GET",
        redirect: "follow",
        headers: BROWSER_HEADERS,
      });
      finalUrl = res.url || finalUrl;
    }

    const coords = parseCoordsFromMapInput(finalUrl);
    if (coords) {
      return NextResponse.json({
        resolvedUrl: finalUrl,
        lat: coords.lat,
        lng: coords.lng,
      });
    }

    const html = await res.text();
    const resolved = await resolveCoordsFromHtmlAndGoogle(html, finalUrl);
    if (resolved.coords) {
      return NextResponse.json({
        resolvedUrl: resolved.resolvedUrl,
        lat: resolved.coords.lat,
        lng: resolved.coords.lng,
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
