"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Car, CarLocation } from "@/lib/types";

export function requestBrowserPosition(
  highAccuracy: boolean,
  timeoutMs: number
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: highAccuracy,
      maximumAge: highAccuracy ? 4000 : 15000,
      timeout: timeoutMs,
    });
  });
}

export async function getFixWithFallback(): Promise<GeolocationPosition> {
  try {
    return await requestBrowserPosition(true, 7000);
  } catch {
    return await requestBrowserPosition(false, 10000);
  }
}

export interface PersistentCarGpsState {
  tracking: boolean;
  pinningOnce: boolean;
  removingPin: boolean;
  statusText: string | null;
  error: string | null;
  startTracking: () => Promise<void>;
  stopTracking: () => Promise<void>;
  pinCurrentSpotOnce: () => Promise<void>;
  removePinnedLocation: () => Promise<void>;
}

export interface PersistentMyGpsState {
  myGps: { lat: number; lng: number } | null;
  myGpsActive: boolean;
  locatingMe: boolean;
  gpsError: string | null;
  enableMyGps: () => Promise<void>;
  disableMyGps: () => void;
}

export function usePersistentGps({
  userId,
  myHeadCar,
  initialCarLocation,
  onCarLocationUpdated,
}: {
  userId: string;
  myHeadCar: Car | null;
  initialCarLocation?: CarLocation;
  onCarLocationUpdated?: (loc: CarLocation) => void;
}) {
  // Car Head persistent GPS state
  const [carTracking, setCarTracking] = useState(false);
  const [pinningOnce, setPinningOnce] = useState(false);
  const [removingPin, setRemovingPin] = useState(false);
  const [carStatusText, setCarStatusText] = useState<string | null>(null);
  const [carError, setCarError] = useState<string | null>(null);

  const carWatchIdRef = useRef<number | null>(null);
  const carHeartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastCarSentAtRef = useRef<number>(0);
  const carTrackingRef = useRef(false);

  // Personal GPS state (for My Current GPS on Map / Directions)
  const [myGps, setMyGps] = useState<{ lat: number; lng: number } | null>(null);
  const [myGpsActive, setMyGpsActive] = useState(false);
  const [locatingMe, setLocatingMe] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const myWatchIdRef = useRef<number | null>(null);

  const carStorageKey = myHeadCar
    ? `hometour_car_gps_enabled:${myHeadCar.id}:${userId}`
    : null;
  const myStorageKey = `hometour_my_gps_enabled:${userId}`;

  const pushCarLocation = useCallback(
    async (
      carId: string,
      isTracking: boolean,
      coords?: GeolocationCoordinates
    ) => {
      const supabase = createClient();
      const nowIso = new Date().toISOString();
      const payload: Record<string, unknown> = {
        car_id: carId,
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
        setCarError(upsertErr.message);
        return false;
      }

      if (data && onCarLocationUpdated) {
        onCarLocationUpdated(data as CarLocation);
      }
      return true;
    },
    [userId, onCarLocationUpdated]
  );

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (
            type: "screen"
          ) => Promise<{ release: () => Promise<void> }>;
        };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        wakeLockRef.current = await nav.wakeLock
          .request("screen")
          .catch(() => null);
      }
    } catch {
      // Optional wake lock
    }
  }, []);

  const clearCarWatchers = useCallback(() => {
    if (carWatchIdRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(carWatchIdRef.current);
      carWatchIdRef.current = null;
    }
    if (carHeartbeatRef.current !== null) {
      clearInterval(carHeartbeatRef.current);
      carHeartbeatRef.current = null;
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => null);
      wakeLockRef.current = null;
    }
  }, []);

  const stopCarTracking = useCallback(async () => {
    carTrackingRef.current = false;
    clearCarWatchers();
    if (carStorageKey && typeof window !== "undefined") {
      localStorage.removeItem(carStorageKey);
    }
    setCarTracking(false);
    setCarStatusText("GPS sharing paused");
    if (myHeadCar) {
      await pushCarLocation(myHeadCar.id, false);
    }
  }, [clearCarWatchers, carStorageKey, myHeadCar, pushCarLocation]);

  const startCarTracking = useCallback(async () => {
    if (!myHeadCar) return;
    const carId = myHeadCar.id;
    setCarError(null);

    if (!("geolocation" in navigator)) {
      setCarError("GPS is not supported on this device/browser.");
      return;
    }

    if (carTrackingRef.current && carWatchIdRef.current !== null) {
      return;
    }

    clearCarWatchers();
    carTrackingRef.current = true;
    setCarTracking(true);
    setCarStatusText("Acquiring live GPS signal...");

    if (carStorageKey && typeof window !== "undefined") {
      localStorage.setItem(carStorageKey, "1");
    }

    await acquireWakeLock();

    try {
      const initialPos = await getFixWithFallback();
      if (!carTrackingRef.current) return;
      lastCarSentAtRef.current = Date.now();
      await pushCarLocation(carId, true, initialPos.coords);
      const speedKmh = initialPos.coords.speed
        ? Math.round(initialPos.coords.speed * 3.6)
        : 0;
      setCarStatusText(
        `Live (Always On) • ${speedKmh} km/h • ±${Math.round(
          initialPos.coords.accuracy
        )}m`
      );
    } catch (geoErr) {
      const ge = geoErr as GeolocationPositionError | undefined;
      if (ge?.code === 1) {
        setCarError(
          "Location permission blocked. Allow Location in browser settings."
        );
        await stopCarTracking();
        return;
      }
      setCarStatusText("Waiting for GPS lock...");
    }

    if (!carTrackingRef.current) return;

    carWatchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastCarSentAtRef.current < 3500) return;
        lastCarSentAtRef.current = now;

        setCarError(null);
        await pushCarLocation(carId, true, pos.coords);
        const speedKmh = pos.coords.speed
          ? Math.round(pos.coords.speed * 3.6)
          : 0;
        setCarStatusText(
          `Live (Always On) • ${speedKmh} km/h • ±${Math.round(
            pos.coords.accuracy
          )}m`
        );
      },
      async (geoErr) => {
        if (geoErr.code === 1) {
          setCarError("Location permission denied in browser settings.");
          await stopCarTracking();
        } else {
          setCarError("Weak GPS signal — retrying automatically...");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      }
    );

    carHeartbeatRef.current = setInterval(async () => {
      const now = Date.now();
      if (now - lastCarSentAtRef.current < 10000) return;
      try {
        const pos = await getFixWithFallback();
        if (!carTrackingRef.current) return;
        lastCarSentAtRef.current = Date.now();
        setCarError(null);
        await pushCarLocation(carId, true, pos.coords);
        setCarStatusText(
          `Live (Always On) • ±${Math.round(pos.coords.accuracy)}m`
        );
      } catch {
        // Ignore transient timeout
      }
    }, 12000);
  }, [
    myHeadCar,
    clearCarWatchers,
    carStorageKey,
    acquireWakeLock,
    pushCarLocation,
    stopCarTracking,
  ]);

  const pinCurrentSpotOnce = useCallback(async () => {
    if (!myHeadCar) return;
    setCarError(null);
    if (!("geolocation" in navigator)) {
      setCarError("GPS is not supported on this device/browser.");
      return;
    }
    setPinningOnce(true);
    try {
      const pos = await getFixWithFallback();
      lastCarSentAtRef.current = Date.now();
      await pushCarLocation(myHeadCar.id, true, pos.coords);
      setCarStatusText(
        `Pinned at ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`
      );
    } catch (err) {
      setCarError(
        err instanceof Error
          ? err.message
          : "Unable to fetch GPS. Check browser location permission."
      );
    } finally {
      setPinningOnce(false);
    }
  }, [myHeadCar, pushCarLocation]);

  const removePinnedLocation = useCallback(async () => {
    if (!myHeadCar) return;
    setCarError(null);
    setRemovingPin(true);
    try {
      carTrackingRef.current = false;
      clearCarWatchers();
      if (carStorageKey && typeof window !== "undefined") {
        localStorage.removeItem(carStorageKey);
      }
      setCarTracking(false);

      const supabase = createClient();
      const nowIso = new Date().toISOString();
      const { data, error: clearErr } = await supabase
        .from("car_locations")
        .upsert(
          {
            car_id: myHeadCar.id,
            lat: null,
            lng: null,
            heading: null,
            speed: null,
            accuracy: null,
            is_tracking: false,
            updated_by: userId,
            updated_at: nowIso,
          },
          { onConflict: "car_id" }
        )
        .select("*")
        .single();

      if (clearErr) {
        setCarError(clearErr.message);
        return;
      }
      if (data && onCarLocationUpdated) {
        onCarLocationUpdated(data as CarLocation);
      }
      setCarStatusText("Pinned location removed");
    } finally {
      setRemovingPin(false);
    }
  }, [myHeadCar, clearCarWatchers, carStorageKey, userId, onCarLocationUpdated]);

  // Personal GPS persistent watch
  const stopMyGps = useCallback(() => {
    if (myWatchIdRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(myWatchIdRef.current);
      myWatchIdRef.current = null;
    }
    if (typeof window !== "undefined") {
      localStorage.removeItem(myStorageKey);
    }
    setMyGpsActive(false);
    setLocatingMe(false);
  }, [myStorageKey]);

  const enableMyGps = useCallback(async () => {
    setGpsError(null);
    if (!("geolocation" in navigator)) {
      setGpsError("GPS is not supported on this browser.");
      return;
    }

    if (myWatchIdRef.current !== null) {
      // Refresh immediate fix
      setLocatingMe(true);
      try {
        const pos = await getFixWithFallback();
        setMyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch {
        // Keep active watch running
      } finally {
        setLocatingMe(false);
      }
      return;
    }

    setLocatingMe(true);
    try {
      const pos = await getFixWithFallback();
      setMyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setMyGpsActive(true);
      if (typeof window !== "undefined") {
        localStorage.setItem(myStorageKey, "1");
      }

      myWatchIdRef.current = navigator.geolocation.watchPosition(
        (p) => {
          setMyGps({ lat: p.coords.latitude, lng: p.coords.longitude });
          setGpsError(null);
        },
        (err) => {
          if (err.code === 1) {
            setGpsError(
              "Location access blocked. Enable GPS in browser settings."
            );
            stopMyGps();
          }
        },
        { enableHighAccuracy: true, maximumAge: 6000, timeout: 20000 }
      );
    } catch (err) {
      const ge = err as GeolocationPositionError | undefined;
      setGpsError(
        ge?.code === 1
          ? "Location access blocked. Enable GPS in browser settings."
          : "Unable to get your current location."
      );
    } finally {
      setLocatingMe(false);
    }
  }, [myStorageKey, stopMyGps]);

  // Auto-resume saved GPS sessions on mount / permission granted
  useEffect(() => {
    let cancelled = false;

    async function autoResume() {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        return;
      }

      const savedCar = carStorageKey
        ? localStorage.getItem(carStorageKey) === "1"
        : false;
      const dbWantsCar = Boolean(
        initialCarLocation?.is_tracking &&
          initialCarLocation?.updated_by === userId
      );
      const savedMy = localStorage.getItem(myStorageKey) === "1";

      // Check browser geolocation permission if available
      let permissionState: PermissionState | "unknown" = "unknown";
      try {
        if ("permissions" in navigator) {
          const res = await navigator.permissions.query({
            name: "geolocation",
          });
          permissionState = res.state;
        }
      } catch {
        permissionState = "unknown";
      }

      if (cancelled) return;

      if (permissionState === "denied") {
        return;
      }

      if ((savedCar || dbWantsCar) && myHeadCar) {
        await startCarTracking();
      }
      if (!cancelled && (savedMy || permissionState === "granted")) {
        await enableMyGps();
      }
    }

    void autoResume();

    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        carTrackingRef.current &&
        !wakeLockRef.current
      ) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      clearCarWatchers();
      if (myWatchIdRef.current !== null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(myWatchIdRef.current);
        myWatchIdRef.current = null;
      }
    };
    // Intentionally run restore once per user/car assignment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, myHeadCar?.id]);

  return {
    carGps: {
      tracking: carTracking,
      pinningOnce,
      removingPin,
      statusText: carStatusText,
      error: carError,
      startTracking: startCarTracking,
      stopTracking: stopCarTracking,
      pinCurrentSpotOnce,
      removePinnedLocation,
    } satisfies PersistentCarGpsState,
    personalGps: {
      myGps,
      myGpsActive,
      locatingMe,
      gpsError,
      enableMyGps,
      disableMyGps: stopMyGps,
    } satisfies PersistentMyGpsState,
  };
}
