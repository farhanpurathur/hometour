"use client";

import {
  ExternalLink,
  MapPin,
  Radio,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { buildGoogleMapsViewUrl } from "@/lib/map-utils";
import type { PersistentCarGpsState } from "@/lib/use-persistent-gps";
import type { Car, CarLocation } from "@/lib/types";

interface CarHeadTrackerProps {
  car: Car;
  currentLocation?: CarLocation;
  gpsState: PersistentCarGpsState;
}

export function CarHeadTracker({
  car,
  currentLocation,
  gpsState,
}: CarHeadTrackerProps) {
  const {
    tracking,
    pinningOnce,
    removingPin,
    statusText,
    error,
    startTracking,
    stopTracking,
    pinCurrentSpotOnce,
    removePinnedLocation,
  } = gpsState;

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
                  ? "Always-on GPS active across all tabs"
                  : currentLocation?.is_tracking
                  ? "Resuming live stream or tap Share GPS"
                  : "Turn on once to stay live across all pages")}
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
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 border border-emerald-100 px-2.5 py-1.5 text-[10px] text-slate-600">
          <span>
            {currentLocation?.is_tracking ? "🟢 Live" : "📍 Last pin"}:{" "}
            {currentLocation!.lat!.toFixed(5)},{" "}
            {currentLocation!.lng!.toFixed(5)}
          </span>
          <div className="flex items-center gap-2.5">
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
            <button
              type="button"
              onClick={removePinnedLocation}
              disabled={removingPin}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              title="Remove pinned car location from map"
            >
              <Trash2 className="h-2.5 w-2.5" />
              {removingPin ? "Removing..." : "Remove Pin"}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-[11px] font-medium text-rose-600">{error}</p>
      )}
    </div>
  );
}
