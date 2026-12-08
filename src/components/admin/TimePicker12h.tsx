"use client";

import { useState } from "react";
import { Clock } from "lucide-react";

const HOURS = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
];

const MINUTES = [
  "00",
  "05",
  "10",
  "15",
  "20",
  "25",
  "30",
  "35",
  "40",
  "45",
  "50",
  "55",
];

export interface Parsed12hTime {
  hour: string;
  minute: string;
  period: "AM" | "PM";
}

export function parse12hTimeLabel(label?: string | null): Parsed12hTime {
  const clean = (label || "").trim().toUpperCase();
  const match = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) {
    return { hour: "", minute: "00", period: "AM" };
  }
  let hr = Math.min(23, Math.max(0, Number(match[1])));
  const min = match[2].padStart(2, "0");
  let period: "AM" | "PM" =
    match[3]?.toUpperCase() === "PM" ? "PM" : "AM";

  if (!match[3]) {
    if (hr >= 12) {
      period = "PM";
      if (hr > 12) hr -= 12;
    } else if (hr === 0) {
      hr = 12;
    }
  } else {
    if (hr === 0) hr = 12;
    if (hr > 12) hr = ((hr - 1) % 12) + 1;
  }

  return {
    hour: String(hr).padStart(2, "0"),
    minute: min,
    period,
  };
}

export function format12hTimeLabel(
  hour: string,
  minute: string,
  period: "AM" | "PM"
): string {
  if (!hour) return "";
  const min = minute || "00";
  return `${hour}:${min} ${period}`;
}

interface TimePicker12hProps {
  value: string;
  onChange: (formatted: string) => void;
  compact?: boolean;
}

export function TimePicker12h({
  value,
  onChange,
  compact = false,
}: TimePicker12hProps) {
  const parsed = parse12hTimeLabel(value);
  const [fallbackPeriod, setFallbackPeriod] = useState<"AM" | "PM">(
    parsed.period
  );

  const hour = parsed.hour;
  const minute = parsed.minute;
  const period = hour ? parsed.period : fallbackPeriod;

  const minuteOptions =
    minute && !MINUTES.includes(minute)
      ? [minute, ...MINUTES].sort()
      : MINUTES;

  function emit(nextHour: string, nextMinute: string, nextPeriod: "AM" | "PM") {
    setFallbackPeriod(nextPeriod);
    if (!nextHour) {
      onChange("");
      return;
    }
    onChange(format12hTimeLabel(nextHour, nextMinute || "00", nextPeriod));
  }

  return (
    <div
      className={`flex items-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 ${
        compact ? "px-2 py-1" : "px-2.5 py-1.5"
      }`}
    >
      <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
      <select
        value={hour}
        onChange={(e) => emit(e.target.value, minute, period)}
        aria-label="Hour"
        className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
      >
        <option value="">Hr</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="text-xs font-bold text-slate-400">:</span>
      <select
        value={minute}
        onChange={(e) => emit(hour || "09", e.target.value, period)}
        aria-label="Minute"
        className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
      >
        {minuteOptions.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>

      <div className="ml-auto inline-flex rounded-xl bg-white p-0.5 border border-slate-200">
        {(["AM", "PM"] as const).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => emit(hour || "09", minute, p)}
            className={`rounded-lg px-1.5 py-0.5 text-[10px] font-extrabold transition ${
              period === p
                ? "bg-slate-950 text-white"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
