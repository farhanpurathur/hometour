export interface ParsedCoords {
  lat: number;
  lng: number;
}

export function isValidCoords(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseDmsToDecimal(
  deg: string,
  min: string,
  sec: string,
  hemi: string
): number {
  const val =
    parseFloat(deg) + parseFloat(min) / 60 + parseFloat(sec) / 3600;
  return hemi === "S" || hemi === "W" ? -val : val;
}

/**
 * Extracts lat/lng directly from common Google Maps URL formats or plain "lat, lng" text.
 */
export function parseCoordsFromMapInput(input: string): ParsedCoords | null {
  const raw = input.trim();
  if (!raw) return null;

  // Plain "lat, lng"
  const plainMatch = raw.match(
    /^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/
  );
  if (plainMatch) {
    const lat = parseFloat(plainMatch[1]);
    const lng = parseFloat(plainMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // !3dLAT!4dLNG or URL-encoded %213dLAT%214dLNG (Google Maps place pin)
  const dataPinMatch = raw.match(
    /(?:!|%21)3d(-?\d+\.\d+)(?:!|%21)4d(-?\d+\.\d+)/i
  );
  if (dataPinMatch) {
    const lat = parseFloat(dataPinMatch[1]);
    const lng = parseFloat(dataPinMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // ?q=LAT,LNG / ?q=loc:LAT,LNG / ?query= / &ll= / &destination= / &center= / &viewpoint=
  const queryMatch = raw.match(
    /[?&](?:q|query|ll|destination|origin|center|sll|daddr|viewpoint)=(?:loc:|loc%3A)?\+?(-?\d+\.\d+)(?:,|%2C)(?:\+|%2B|%20|\s)*(-?\d+\.\d+)/i
  );
  if (queryMatch) {
    const lat = parseFloat(queryMatch[1]);
    const lng = parseFloat(queryMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // /search/LAT,LNG or /place/LAT,LNG
  const pathCoordsMatch = raw.match(
    /\/(?:search|place)\/\+?(-?\d+\.\d+)(?:,|%2C)(?:\+|%2B|%20|\s)*(-?\d+\.\d+)/i
  );
  if (pathCoordsMatch) {
    const lat = parseFloat(pathCoordsMatch[1]);
    const lng = parseFloat(pathCoordsMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // DMS format in URL or text, e.g. 10°51'01.8"N 76°16'16.0"E
  const decoded = safeDecode(raw);
  const dmsMatch = decoded.match(
    /(\d{1,2})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]\s*([NS])[\s+_,]*(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]\s*([EW])/i
  );
  if (dmsMatch) {
    const lat = parseDmsToDecimal(
      dmsMatch[1],
      dmsMatch[2],
      dmsMatch[3],
      dmsMatch[4].toUpperCase()
    );
    const lng = parseDmsToDecimal(
      dmsMatch[5],
      dmsMatch[6],
      dmsMatch[7],
      dmsMatch[8].toUpperCase()
    );
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  // @LAT,LNG,zoom (camera viewport fallback)
  const atMatch = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  return null;
}

export function isShortMapUrl(input: string): boolean {
  try {
    const u = new URL(input.trim());
    return (
      u.hostname === "maps.app.goo.gl" ||
      u.hostname === "goo.gl" ||
      u.hostname === "g.co" ||
      u.hostname === "share.google"
    );
  } catch {
    return false;
  }
}

export function buildGoogleMapsDirUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function buildGoogleMapsRouteUrl(
  destLat: number,
  destLng: number,
  originLat?: number | null,
  originLng?: number | null
): string {
  if (
    originLat != null &&
    originLng != null &&
    isValidCoords(originLat, originLng)
  ) {
    return `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${destLat},${destLng}&travelmode=driving`;
  }
  return buildGoogleMapsDirUrl(destLat, destLng);
}

export function buildGoogleMapsViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function buildGoogleMapsStreetViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
}

export function buildGoogleMapsMultiStopUrl(
  stops: Array<{ lat: number; lng: number }>,
  origin?: { lat: number; lng: number } | null
): string | null {
  if (stops.length === 0) return null;
  const last = stops[stops.length - 1];
  const waypoints = stops.slice(0, -1).slice(0, 9);
  const params = new URLSearchParams({
    api: "1",
    destination: `${last.lat},${last.lng}`,
    travelmode: "driving",
  });
  if (origin && isValidCoords(origin.lat, origin.lng)) {
    params.set("origin", `${origin.lat},${origin.lng}`);
  }
  if (waypoints.length > 0) {
    params.set(
      "waypoints",
      waypoints.map((w) => `${w.lat},${w.lng}`).join("|")
    );
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function formatHeadingCardinal(deg?: number | null): string | null {
  if (deg == null || !Number.isFinite(deg)) return null;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${dirs[idx]} (${Math.round(deg)}°)`;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

export function formatDurationMinutes(minutes: number): string {
  if (minutes < 1) return "< 1 min";
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins} min`;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function estimateArrivalClock(durationMinutes: number): string {
  const target = new Date(Date.now() + durationMinutes * 60_000);
  return target.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
