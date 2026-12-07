"use client";

import { useEffect, useRef, useState } from "react";
import { Radio, ShieldCheck, Square } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Car, CarLocation } from "@/lib/types";

interface CarHeadTrackerProps {
  car: Car;
  currentLocation?: CarLocation;
  userId: string;
}

export function CarHeadTracker({
  car,
  currentLocation,
  userId,
}: CarHeadTrackerProps) {
  const [tracking, setTracking] = useState(Boolean(currentLocation?.is_tracking));
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastSentAtRef = useRef<number>(0);

  async function pushLocation(
    isTracking: boolean,
    coords?: GeolocationCoordinates
  ) {
    const supabase = createClient();
    const payload: Record<string, unknown> = {
      car_id: car.id,
      is_tracking: isTracking,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    if (coords) {
      payload.lat = coords.latitude;
      payload.lng = coords.longitude;
      payload.heading = coords.heading;
      payload.speed = coords.speed;
      payload.accuracy = coords.accuracy;
    }

    const { error: upsertErr } = await supabase
      .from("car_locations")
      .upsert(payload, { onConflict: "car_id" });

    if (upsertErr) {
      setError(upsertErr.message);
    }
  }

  async function startTracking() {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError("GPS is not supported on this device/browser.");
      return;
    }

    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        wakeLockRef.current = await nav.wakeLock.request("screen").catch(() => null);
      }
    } catch {
      // Optional wake lock
    }

    setTracking(true);
    setStatusText("Acquiring GPS signal...");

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
      (geoErr) => {
        setError(geoErr.message || "Unable to read GPS location.");
        stopTracking();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );
  }

  async function stopTracking() {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => null);
      wakeLockRef.current = null;
    }
    setTracking(false);
    setStatusText("GPS sharing paused");
    await pushLocation(false);
  }

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      wakeLockRef.current?.release().catch(() => null);
    };
  }, []);

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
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
                  : "Tap Start to share live car location")}
            </p>
          </div>
        </div>

        {tracking ? (
          <button
            type="button"
            onClick={stopTracking}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-sm active:scale-95"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={startTracking}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm active:scale-95"
          >
            <Radio className="h-3.5 w-3.5" />
            Share GPS
          </button>
        )}
      </div>

      {error && (
        <p className="mt-2 text-[11px] font-medium text-rose-600">{error}</p>
      )}
    </div>
  );
}
