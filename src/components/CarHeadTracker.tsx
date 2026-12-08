"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, MapPin, Radio, ShieldCheck, Square } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { buildGoogleMapsViewUrl } from "@/lib/map-utils";
import type { Car, CarLocation } from "@/lib/types";

interface CarHeadTrackerProps {
  car: Car;
  currentLocation?: CarLocation;
  userId: string;
  onLocationUpdated?: (loc: CarLocation) => void;
}

function requestBrowserPosition(highAccuracy: boolean, timeoutMs: number) {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: highAccuracy,
      maximumAge: highAccuracy ? 4000 : 15000,
      timeout: timeoutMs,
    });
  });
}

export function CarHeadTracker({
  car,
  currentLocation,
  userId,
  onLocationUpdated,
}: CarHeadTrackerProps) {
  // Only true when THIS device tab has an active GPS watch/heartbeat running
  const [tracking, setTracking] = useState(false);
  const [pinningOnce, setPinningOnce] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastSentAtRef = useRef<number>(0);

  const pushLocation = useCallback(
    async (isTracking: boolean, coords?: GeolocationCoordinates) => {
      const supabase = createClient();
      const nowIso = new Date().toISOString();
      const payload: Record<string, unknown> = {
        car_id: car.id,
        is_tracking: isTracking,
        updated_by: userId,
        updated_at: nowIso,
      };
      if (coords) {
        payload.lat = coords.latitude;
        payload.lng = coords.longitude;
        payload.heading = coords.heading;
        payload.speed = coords.speed;
        payload.accuracy = coords.accuracy;
      }

      const { data, error: upsertErr } = await supabase
        .from("car_locations")
        .upsert(payload, { onConflict: "car_id" })
        .select("*")
        .single();

      if (upsertErr) {
        setError(upsertErr.message);
        return false;
      }

      if (data && onLocationUpdated) {
        onLocationUpdated(data as CarLocation);
      }
      return true;
    },
    [car.id, userId, onLocationUpdated]
  );

  const getFixWithFallback = useCallback(async () => {
    try {
      return await requestBrowserPosition(true, 7000);
    } catch {
      // Fallback to coarse/network geolocation when GPS hardware times out indoors
      return await requestBrowserPosition(false, 10000);
    }
  }, []);

  const stopTracking = useCallback(async () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (heartbeatRef.current !== null) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => null);
      wakeLockRef.current = null;
    }
    setTracking(false);
    setStatusText("GPS sharing paused");
    await pushLocation(false);
  }, [pushLocation]);

  async function startTracking() {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError("GPS is not supported on this device/browser.");
      return;
    }

    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (type: "screen") => Promise<{ release: () => Promise<void> }>;
        };
      };
      if (nav.wakeLock) {
        wakeLockRef.current = await nav.wakeLock
          .request("screen")
          .catch(() => null);
      }
    } catch {
      // Optional wake lock
    }

    setTracking(true);
    setStatusText("Acquiring GPS signal...");

    // 1. Immediately obtain and push an initial fix (with coarse fallback)
    try {
      const initialPos = await getFixWithFallback();
      lastSentAtRef.current = Date.now();
      await pushLocation(true, initialPos.coords);
      const speedKmh = initialPos.coords.speed
        ? Math.round(initialPos.coords.speed * 3.6)
        : 0;
      setStatusText(
        `Live • ${speedKmh} km/h • ±${Math.round(initialPos.coords.accuracy)}m`
      );
    } catch (geoErr) {
      const ge = geoErr as GeolocationPositionError | undefined;
      if (ge?.code === 1) {
        setError(
          "Location permission blocked. Allow Location in your browser settings and try again."
        );
        await stopTracking();
        return;
      }
      setStatusText("Waiting for GPS lock...");
    }

    // 2. Continuous watchPosition listener
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastSentAtRef.current < 3500) return;
        lastSentAtRef.current = now;

        await pushLocation(true, pos.coords);
        const speedKmh = pos.coords.speed
          ? Math.round(pos.coords.speed * 3.6)
          : 0;
        setStatusText(
          `Live • ${speedKmh} km/h • ±${Math.round(pos.coords.accuracy)}m`
        );
      },
      async (geoErr) => {
        if (geoErr.code === 1) {
          setError("Location permission denied in browser settings.");
          await stopTracking();
        } else {
          setError(
            "Weak GPS signal — retrying automatically..."
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      }
    );

    // 3. Heartbeat fallback every 12s in case mobile browser suspends watchPosition
    heartbeatRef.current = setInterval(async () => {
      const now = Date.now();
      if (now - lastSentAtRef.current < 10000) return;
      try {
        const pos = await getFixWithFallback();
        lastSentAtRef.current = Date.now();
        setError(null);
        await pushLocation(true, pos.coords);
        setStatusText(
          `Live • ±${Math.round(pos.coords.accuracy)}m`
        );
      } catch {
        // Ignore transient timeout
      }
    }, 12000);
  }

  async function pinCurrentSpotOnce() {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError("GPS is not supported on this device/browser.");
      return;
    }
    setPinningOnce(true);
    try {
      const pos = await getFixWithFallback();
      lastSentAtRef.current = Date.now();
      await pushLocation(true, pos.coords);
      setStatusText(
        `Pinned at ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to fetch GPS. Check browser location permission."
      );
    } finally {
      setPinningOnce(false);
    }
  }

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (heartbeatRef.current !== null) {
        clearInterval(heartbeatRef.current);
      }
      wakeLockRef.current?.release().catch(() => null);
    };
  }, []);

  const hasSavedCoords =
    currentLocation?.lat != null && currentLocation?.lng != null;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50/80 p-3.5 shadow-sm space-y-2">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: car.color }}
          >
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">
              Car Head GPS • {car.name}
            </p>
            <p className="text-[11px] text-emerald-800 truncate">
              {statusText ||
                (tracking
                  ? "Broadcasting live location to batch"
                  : currentLocation?.is_tracking
                  ? "Tap Share GPS to resume live stream on this device"
                  : "Tap Share GPS so the whole batch sees this car")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!tracking && (
            <button
              type="button"
              onClick={pinCurrentSpotOnce}
              disabled={pinningOnce}
              title="Send current location once"
              className="inline-flex items-center gap-1 rounded-xl bg-white border border-emerald-200 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 shadow-2xs active:scale-95 disabled:opacity-50"
            >
              <MapPin className="h-3.5 w-3.5" />
              {pinningOnce ? "Pinning..." : "Pin Spot"}
            </button>
          )}
          {tracking ? (
            <button
              type="button"
              onClick={stopTracking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-sm active:scale-95"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={startTracking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm active:scale-95"
            >
              <Radio className="h-3.5 w-3.5" />
              Share GPS
            </button>
          )}
        </div>
      </div>

      {hasSavedCoords && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/80 border border-emerald-100 px-2.5 py-1.5 text-[10px] text-slate-600">
          <span>
            {currentLocation?.is_tracking ? "🟢 Live" : "📍 Last pin"}:{" "}
            {currentLocation!.lat!.toFixed(5)},{" "}
            {currentLocation!.lng!.toFixed(5)}
          </span>
          <a
            href={buildGoogleMapsViewUrl(
              currentLocation!.lat!,
              currentLocation!.lng!
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
          >
            Verify on Maps <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      )}

      {error && (
        <p className="text-[11px] font-medium text-rose-600">{error}</p>
      )}
    </div>
  );
}
