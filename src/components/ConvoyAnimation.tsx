"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export function ConvoyAnimation() {
  const [phase, setPhase] = useState<"driving" | "stopped" | "alighting">("driving");
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    const t1 = setTimeout(() => setPhase("stopped"), 2200);
    const t2 = setTimeout(() => setPhase("alighting"), 2850);
    const t3 = setTimeout(() => {
      setPhase("driving");
      setCycle((c) => c + 1);
    }, 8200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [cycle]);

  return (
    <div className="relative w-full overflow-hidden rounded-3xl bg-gradient-to-b from-sky-950 via-indigo-950 to-slate-900 border border-white/10 shadow-xl">
      <div className="relative h-44 sm:h-48 w-full select-none">
        <svg
          key={cycle}
          viewBox="0 0 420 185"
          className="h-full w-full"
          preserveAspectRatio="xMidYMax slice"
          aria-label="Convoy cars arriving at a batchmate's house"
        >
          <defs>
            <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="65%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#334155" />
            </linearGradient>
            <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>

          <rect width="420" height="185" fill="url(#skyGrad)" />

          <circle cx="52" cy="34" r="14" fill="#fde68a" opacity="0.9" />
          <circle cx="57" cy="31" r="12" fill="#0f172a" />
          <circle cx="110" cy="24" r="1.5" fill="#e2e8f0" opacity="0.7" />
          <circle cx="168" cy="38" r="1.2" fill="#e2e8f0" opacity="0.5" />
          <circle cx="222" cy="18" r="1.6" fill="#fde68a" opacity="0.8" />
          <circle cx="385" cy="28" r="1.4" fill="#e2e8f0" opacity="0.6" />

          <path
            d="M0 132 Q85 95 180 128 T360 118 T420 132 L420 142 L0 142 Z"
            fill="#1e293b"
          />

          <g transform="translate(245, 92)">
            <rect x="8" y="24" width="5" height="20" rx="2" fill="#78350f" />
            <circle cx="10.5" cy="18" r="14" fill="#059669" />
            <circle cx="4" cy="24" r="10" fill="#10b981" />
          </g>
          <g transform="translate(382, 96)">
            <rect x="7" y="22" width="5" height="18" rx="2" fill="#78350f" />
            <circle cx="9.5" cy="16" r="13" fill="#047857" />
          </g>

          <g transform="translate(274, 62)">
            <rect
              x="12"
              y="28"
              width="86"
              height="48"
              rx="4"
              fill="#f8fafc"
              stroke="#cbd5e1"
              strokeWidth="1.5"
            />
            <polygon
              points="4,30 55,2 106,30"
              fill="#ea580c"
              stroke="#c2410c"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <rect x="76" y="8" width="10" height="16" rx="2" fill="#9a3412" />
            <rect x="40" y="45" width="30" height="5" rx="2" fill="#0f766e" />
            <rect x="47" y="50" width="16" height="26" rx="2" fill="#92400e" />
            <circle cx="60" cy="63" r="1.4" fill="#fbbf24" />
            <rect x="20" y="39" width="15" height="14" rx="2" fill="#fde047" />
            <line x1="27.5" y1="39" x2="27.5" y2="53" stroke="#ca8a04" strokeWidth="1" />
            <line x1="20" y1="46" x2="35" y2="46" stroke="#ca8a04" strokeWidth="1" />
            <rect x="75" y="39" width="15" height="14" rx="2" fill="#fde047" />
            <line x1="82.5" y1="39" x2="82.5" y2="53" stroke="#ca8a04" strokeWidth="1" />
            <line x1="75" y1="46" x2="90" y2="46" stroke="#ca8a04" strokeWidth="1" />

            <motion.g
              initial={{ opacity: 0, y: 4 }}
              animate={
                phase === "alighting"
                  ? { opacity: 1, y: 0 }
                  : { opacity: 0.4, y: 3 }
              }
              transition={{ duration: 0.4 }}
            >
              <circle cx="38" cy="62" r="4" fill="#fbbf24" />
              <rect x="34.5" y="66.5" width="7" height="10" rx="3" fill="#10b981" />
            </motion.g>
          </g>

          <rect x="0" y="138" width="420" height="7" fill="#64748b" />
          <rect x="0" y="145" width="420" height="40" fill="url(#roadGrad)" />
          <line
            x1="0"
            y1="164"
            x2="420"
            y2="164"
            stroke="#fbbf24"
            strokeWidth="2"
            strokeDasharray="16 14"
            opacity="0.7"
          />

          <motion.g
            initial={{ x: -120 }}
            animate={{
              x: 210,
              y: phase === "stopped" ? [0, -1.5, 0] : 0,
            }}
            transition={{
              x: { duration: 2.2, ease: [0.22, 1, 0.36, 1] },
              y: { duration: 0.35 },
            }}
          >
            <polygon
              points="76,133 115,123 115,143"
              fill="#fef08a"
              opacity={phase === "driving" ? 0.28 : 0.12}
            />
            <path
              d="M8 134 L14 120 Q18 115 26 115 L54 115 Q62 115 67 122 L76 125 Q80 126 80 131 L80 139 L6 139 L6 135 Z"
              fill="#f59e0b"
            />
            <path
              d="M19 122 L24 118 L41 118 L41 124 L17 124 Z"
              fill="#bae6fd"
            />
            <path
              d="M44 118 L55 118 L63 124 L44 124 Z"
              fill="#bae6fd"
            />
            <rect
              x="5"
              y="128"
              width="3"
              height="5"
              rx="1"
              fill={phase === "stopped" ? "#ef4444" : "#991b1b"}
            />
            <circle cx="22" cy="140" r="6.5" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
            <circle cx="22" cy="140" r="2.2" fill="#e2e8f0" />
            <circle cx="62" cy="140" r="6.5" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
            <circle cx="62" cy="140" r="2.2" fill="#e2e8f0" />
          </motion.g>

          <motion.g
            initial={{ x: -240 }}
            animate={{
              x: 105,
              y: phase === "stopped" ? [0, -1.5, 0] : 0,
            }}
            transition={{
              x: { duration: 2.35, ease: [0.22, 1, 0.36, 1] },
              y: { duration: 0.35, delay: 0.08 },
            }}
          >
            <polygon
              points="74,135 105,127 105,143"
              fill="#fef08a"
              opacity={phase === "driving" ? 0.25 : 0.1}
            />
            <path
              d="M8 136 L15 123 Q20 118 28 118 L50 118 Q58 118 64 125 L74 128 Q78 129 78 134 L78 141 L6 141 Z"
              fill="#3b82f6"
            />
            <path d="M21 124 L26 120 L39 120 L39 126 L19 126 Z" fill="#dbeafe" />
            <path d="M42 120 L52 120 L59 126 L42 126 Z" fill="#dbeafe" />
            <rect
              x="5"
              y="130"
              width="3"
              height="5"
              rx="1"
              fill={phase === "stopped" ? "#ef4444" : "#991b1b"}
            />
            <circle cx="21" cy="142" r="6.2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
            <circle cx="21" cy="142" r="2" fill="#e2e8f0" />
            <circle cx="60" cy="142" r="6.2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
            <circle cx="60" cy="142" r="2" fill="#e2e8f0" />
          </motion.g>

          <AnimatePresence>
            {phase === "alighting" && (
              <g>
                <motion.g
                  initial={{ x: 245, y: 128, opacity: 0, scale: 0.6 }}
                  animate={{ x: [245, 258, 290], y: [128, 122, 122], opacity: 1, scale: 1 }}
                  transition={{ duration: 1.5, ease: "easeOut" }}
                >
                  <circle cx="0" cy="0" r="4.2" fill="#fed7aa" />
                  <rect x="-3.5" y="4.5" width="7" height="10" rx="3" fill="#ec4899" />
                  <line x1="-2" y1="14.5" x2="-2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                  <line x1="2" y1="14.5" x2="2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                </motion.g>

                <motion.g
                  initial={{ x: 232, y: 129, opacity: 0, scale: 0.6 }}
                  animate={{ x: [232, 245, 272], y: [129, 123, 123], opacity: 1, scale: 1 }}
                  transition={{ duration: 1.65, delay: 0.2, ease: "easeOut" }}
                >
                  <circle cx="0" cy="0" r="4.2" fill="#fde68a" />
                  <rect x="-3.5" y="4.5" width="7" height="10" rx="3" fill="#06b6d4" />
                  <line x1="-2" y1="14.5" x2="-2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                  <line x1="2" y1="14.5" x2="2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                </motion.g>

                <motion.g
                  initial={{ x: 145, y: 130, opacity: 0, scale: 0.6 }}
                  animate={{ x: [145, 165, 226], y: [130, 124, 124], opacity: 1, scale: 1 }}
                  transition={{ duration: 1.9, delay: 0.35, ease: "easeOut" }}
                >
                  <circle cx="0" cy="0" r="4.2" fill="#fdba74" />
                  <rect x="-3.5" y="4.5" width="7" height="10" rx="3" fill="#a855f7" />
                  <line x1="-2" y1="14.5" x2="-2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                  <line x1="2" y1="14.5" x2="2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                </motion.g>

                <motion.g
                  initial={{ x: 130, y: 131, opacity: 0, scale: 0.6 }}
                  animate={{ x: [130, 148, 206], y: [131, 125, 125], opacity: 1, scale: 1 }}
                  transition={{ duration: 2.0, delay: 0.55, ease: "easeOut" }}
                >
                  <circle cx="0" cy="0" r="4.2" fill="#fef08a" />
                  <rect x="-3.5" y="4.5" width="7" height="10" rx="3" fill="#22c55e" />
                  <line x1="-2" y1="14.5" x2="-2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                  <line x1="2" y1="14.5" x2="2.5" y2="21" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
                </motion.g>
              </g>
            )}
          </AnimatePresence>
        </svg>

        <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-slate-950/70 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md border border-white/10">
          <span
            className={`h-2 w-2 rounded-full ${
              phase === "driving"
                ? "bg-amber-400 animate-pulse"
                : phase === "stopped"
                ? "bg-rose-400"
                : "bg-emerald-400"
            }`}
          />
          {phase === "driving" && "Convoy on the way..."}
          {phase === "stopped" && "Arrived at stop!"}
          {phase === "alighting" && "Batchmates stepping out!"}
        </div>
      </div>
    </div>
  );
}
