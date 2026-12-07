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

export function parseCoordsFromMapInput(input: string): ParsedCoords | null {
  const raw = input.trim();
  if (!raw) return null;

  const plainMatch = raw.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (plainMatch) {
    const lat = parseFloat(plainMatch[1]);
    const lng = parseFloat(plainMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  const dataPinMatch = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (dataPinMatch) {
    const lat = parseFloat(dataPinMatch[1]);
    const lng = parseFloat(dataPinMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  const atMatch = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  const queryMatch = raw.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i);
  if (queryMatch) {
    const lat = parseFloat(queryMatch[1]);
    const lng = parseFloat(queryMatch[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  const searchPathMatch = raw.match(/\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/);
  if (searchPathMatch) {
    const lat = parseFloat(searchPathMatch[1]);
    const lng = parseFloat(searchPathMatch[2]);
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
      u.hostname === "g.co"
    );
  } catch {
    return false;
  }
}

export function buildGoogleMapsDirUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function buildGoogleMapsViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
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
