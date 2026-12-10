"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Move } from "lucide-react";

export type AiDockSide = "bottom" | "right" | "left" | "top";

export type MascotMood =
  | "happy"
  | "hungry"
  | "cool"
  | "thinking"
  | "wink"
  | "surprised";

const FUNNY_ROTATION: Array<{ mood: MascotMood; line: string }> = [
  { mood: "wink", line: "Tap me! 😉" },
  { mood: "hungry", line: "Food check? 🍛" },
  { mood: "cool", line: "Tour guide 😎" },
  { mood: "thinking", line: "Next stop? 🤔" },
  { mood: "happy", line: "Ask me! 🚗" },
  { mood: "surprised", line: "Whoa, live! 👀" },
];

export function MascotFace3D({
  mood,
  size = 56,
  isWalking = true,
  facingLeft = false,
  isAdmin = false,
}: {
  mood: MascotMood;
  size?: number;
  isWalking?: boolean;
  facingLeft?: boolean;
  isAdmin?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size * 1.18}
      viewBox="0 0 80 94"
      className="drop-shadow-[0_6px_8px_rgba(15,23,42,0.35)] overflow-visible select-none"
      style={{
        transform: facingLeft ? "scaleX(-1)" : undefined,
        transition: "transform 0.25s ease",
      }}
    >
      <defs>
        {/* 3D Skin Sphere Gradient */}
        <radialGradient id="skin3d" cx="38%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#ffedd5" />
          <stop offset="55%" stopColor="#fdba74" />
          <stop offset="100%" stopColor="#ea580c" />
        </radialGradient>

        {/* 3D Hoodie Torso Gradient */}
        <linearGradient id="shirt3d" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={isAdmin ? "#fbbf24" : "#38bdf8"} />
          <stop offset="55%" stopColor={isAdmin ? "#d97706" : "#2563eb"} />
          <stop offset="100%" stopColor={isAdmin ? "#92400e" : "#1e1b4b"} />
        </linearGradient>

        {/* 3D Cap / Hair Gradient */}
        <linearGradient id="cap3d" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#065f46" />
        </linearGradient>

        {/* 3D Backpack Gradient */}
        <linearGradient id="pack3d" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f43f5e" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>

        {/* Ground Shadow */}
        <radialGradient id="groundShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0f172a" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ground 3D Shadow */}
      <motion.ellipse
        cx="40"
        cy="89"
        rx="20"
        ry="5"
        fill="url(#groundShadow)"
        animate={isWalking ? { rx: [18, 22, 18] } : { rx: 20 }}
        transition={{ repeat: Infinity, duration: 0.7 }}
      />

      {/* Left Leg (in-place dance tap groove) */}
      <motion.g
        style={{ transformOrigin: "34px 66px" }}
        animate={
          isWalking ? { rotate: [-9, 7, -9], y: [0, -1.5, 0] } : { rotate: 0, y: 0 }
        }
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
      >
        <rect x="29" y="64" width="9" height="17" rx="4.5" fill="#1e293b" />
        <rect x="28" y="77" width="13" height="7" rx="3.5" fill="#f8fafc" />
        <rect x="28" y="81" width="13" height="3" rx="1.5" fill="#10b981" />
      </motion.g>

      {/* Right Leg (in-place dance tap groove) */}
      <motion.g
        style={{ transformOrigin: "46px 66px" }}
        animate={
          isWalking ? { rotate: [7, -9, 7], y: [-1.5, 0, -1.5] } : { rotate: 0, y: 0 }
        }
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
      >
        <rect x="42" y="64" width="9" height="17" rx="4.5" fill="#334155" />
        <rect x="41" y="77" width="13" height="7" rx="3.5" fill="#ffffff" />
        <rect x="41" y="81" width="13" height="3" rx="1.5" fill="#10b981" />
      </motion.g>

      {/* Back Arm (happy dance sway) */}
      <motion.g
        style={{ transformOrigin: "26px 46px" }}
        animate={isWalking ? { rotate: [16, -34, 16] } : { rotate: -6 }}
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
      >
        <rect x="19" y="45" width="8" height="18" rx="4" fill="#1d4ed8" />
        <circle cx="23" cy="64" r="4" fill="url(#skin3d)" />
      </motion.g>

      {/* 3D Backpack */}
      <motion.g
        animate={isWalking ? { y: [0, -3.5, 0], rotate: [-2.5, 2.5, -2.5] } : { y: 0, rotate: 0 }}
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
        style={{ transformOrigin: "40px 54px" }}
      >
        <rect x="17" y="42" width="12" height="22" rx="6" fill="url(#pack3d)" />
        <rect x="19" y="46" width="4" height="10" rx="2" fill="#fda4af" opacity="0.45" />
      </motion.g>

      {/* 3D Torso Hoodie (rhythmic dance groove) */}
      <motion.g
        animate={
          isWalking
            ? { y: [0, -3.5, 0, -2.5, 0], rotate: [-3, 3, -3] }
            : { y: 0, rotate: 0 }
        }
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
        style={{ transformOrigin: "40px 54px" }}
      >
        <rect x="24" y="40" width="32" height="28" rx="12" fill="url(#shirt3d)" />
        {/* Specular 3D Chest Highlight */}
        <ellipse cx="36" cy="48" rx="8" ry="4" fill="#ffffff" opacity="0.22" />
        {/* Tiny AI chest badge */}
        <rect x="34" y="53" width="14" height="8" rx="4" fill="#0f172a" opacity="0.85" />
        <text
          x="41"
          y="59.2"
          textAnchor="middle"
          fontSize="6"
          fontWeight="800"
          fill="#34d399"
        >
          AI
        </text>
      </motion.g>

      {/* Front Arm (playful wave / dance groove) */}
      <motion.g
        style={{ transformOrigin: "54px 46px" }}
        animate={
          isWalking
            ? { rotate: [-42, 18, -42] }
            : mood === "happy"
            ? { rotate: [-15, -55, -15] }
            : { rotate: 8 }
        }
        transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut" }}
      >
        <rect x="52" y="45" width="8" height="18" rx="4" fill={isAdmin ? "#f59e0b" : "#3b82f6"} />
        <circle cx="56" cy="64" r="4" fill="url(#skin3d)" />
      </motion.g>

      {/* 3D Head & Expressive Face (bopping to the beat) */}
      <motion.g
        animate={
          isWalking
            ? { y: [0, -3.5, 0], rotate: [-6, 6, -6] }
            : mood === "thinking"
            ? { rotate: [0, -6, 0] }
            : { y: [0, -1.5, 0] }
        }
        transition={{ repeat: Infinity, duration: isWalking ? 0.7 : 1.6, ease: "easeInOut" }}
        style={{ transformOrigin: "40px 26px" }}
      >
        {/* Ears */}
        <circle cx="20" cy="26" r="4.5" fill="#fb923c" />
        <circle cx="60" cy="26" r="4.5" fill="#fdba74" />

        {/* 3D Spherical Head */}
        <circle cx="40" cy="24" r="20" fill="url(#skin3d)" />
        {/* Forehead 3D Gloss */}
        <ellipse cx="33" cy="14" rx="7" ry="3.5" fill="#ffffff" opacity="0.32" />

        {/* 3D Cap */}
        <path
          d="M 20 19 C 22 4, 58 4, 60 19 Z"
          fill="url(#cap3d)"
        />
        {/* Cap Visor */}
        <path
          d="M 34 17 Q 56 15 65 20 Q 54 22 34 19 Z"
          fill="#047857"
        />
        <ellipse cx="34" cy="10" rx="6" ry="2" fill="#ffffff" opacity="0.28" />

        {/* Rosy 3D Cheeks */}
        <ellipse cx="29" cy="30" rx="3.8" ry="2.2" fill="#fb7185" opacity="0.45" />
        <ellipse cx="53" cy="30" rx="3.8" ry="2.2" fill="#fb7185" opacity="0.45" />

        {/* EYES BY MOOD */}
        {mood === "cool" ? (
          <g>
            {/* Cool Sunglasses */}
            <rect x="26" y="21" width="13" height="8" rx="2.5" fill="#0f172a" />
            <rect x="43" y="21" width="13" height="8" rx="2.5" fill="#0f172a" />
            <line x1="39" y1="24" x2="43" y2="24" stroke="#0f172a" strokeWidth="2" />
            <line x1="28" y1="23" x2="32" y2="27" stroke="#38bdf8" strokeWidth="1.5" />
            <line x1="45" y1="23" x2="49" y2="27" stroke="#38bdf8" strokeWidth="1.5" />
          </g>
        ) : mood === "wink" ? (
          <g>
            {/* Left open eye */}
            <circle cx="33" cy="25" r="3.6" fill="#0f172a" />
            <circle cx="34.2" cy="23.8" r="1.2" fill="#ffffff" />
            {/* Right winking arc */}
            <path
              d="M 45 25 Q 49 22 53 25"
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        ) : mood === "hungry" ? (
          <g>
            {/* Starry excited eyes */}
            <circle cx="33" cy="25" r="4" fill="#0f172a" />
            <circle cx="34" cy="23.5" r="1.5" fill="#fde047" />
            <circle cx="49" cy="25" r="4" fill="#0f172a" />
            <circle cx="50" cy="23.5" r="1.5" fill="#fde047" />
          </g>
        ) : mood === "surprised" ? (
          <g>
            <circle cx="33" cy="24" r="4.3" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
            <circle cx="33.5" cy="24" r="2.2" fill="#0f172a" />
            <circle cx="49" cy="24" r="4.3" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
            <circle cx="49.5" cy="24" r="2.2" fill="#0f172a" />
          </g>
        ) : (
          <g>
            {/* Standard expressive 3D eyes */}
            <circle cx="33" cy="25" r="3.5" fill="#0f172a" />
            <circle cx="34" cy="23.8" r="1.2" fill="#ffffff" />
            <circle cx="49" cy="25" r="3.5" fill="#0f172a" />
            <circle cx="50" cy="23.8" r="1.2" fill="#ffffff" />
            {mood === "thinking" && (
              <>
                <line x1="29" y1="19" x2="36" y2="20" stroke="#7c2d12" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M 45 19 Q 49 16 53 19" fill="none" stroke="#7c2d12" strokeWidth="1.8" strokeLinecap="round" />
              </>
            )}
          </g>
        )}

        {/* MOUTH BY MOOD */}
        {mood === "happy" || mood === "wink" ? (
          <path
            d="M 34 32 Q 41 39 48 32"
            fill="#991b1b"
            stroke="#7f1d1d"
            strokeWidth="1.2"
          />
        ) : mood === "hungry" ? (
          <g>
            <path d="M 35 32 Q 41 37 47 32" fill="#7f1d1d" />
            <path d="M 39 34 Q 41 41 44 34 Z" fill="#fb7185" />
          </g>
        ) : mood === "surprised" ? (
          <ellipse cx="41" cy="34" rx="3.4" ry="4" fill="#7f1d1d" />
        ) : mood === "thinking" ? (
          <path
            d="M 36 34 Q 39 32 42 34 T 47 34"
            fill="none"
            stroke="#7c2d12"
            strokeWidth="2"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M 35 33 Q 42 37 48 31"
            fill="none"
            stroke="#7c2d12"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
      </motion.g>
    </svg>
  );
}

interface WalkingMascot3DProps {
  onOpen: () => void;
  isAdmin: boolean;
  isDrawerOpen: boolean;
  side?: AiDockSide;
  onChangeSide?: (side: AiDockSide) => void;
}

const SIDE_CYCLE: AiDockSide[] = ["bottom", "right", "top", "left"];
const EDGE_RATIO_STORAGE_KEY = "hometour_ai_edge_ratio";
const EDGE_PAD = 8;
const TOP_SAFE = 68;
const BOTTOM_SAFE = 76;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function WalkingMascot3D({
  onOpen,
  isAdmin,
  isDrawerOpen,
  side = "bottom",
  onChangeSide,
}: WalkingMascot3DProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [edgeRatio, setEdgeRatio] = useState(0.96);
  const [viewport, setViewport] = useState<{ w: number; h: number } | null>(
    null
  );
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: 96,
    h: 86,
  });

  const bubbleRef = useRef<HTMLDivElement | null>(null);

  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startBoxX: number;
    startBoxY: number;
    lastBoxX: number;
    lastBoxY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const moodTimer = setInterval(() => {
      setStepIdx((i) => (i + 1) % FUNNY_ROTATION.length);
    }, 3600);

    const initTimer = setTimeout(() => {
      if (typeof window !== "undefined") {
        setViewport({ w: window.innerWidth, h: window.innerHeight });
        const savedRatio = Number(
          localStorage.getItem(EDGE_RATIO_STORAGE_KEY)
        );
        if (Number.isFinite(savedRatio) && savedRatio >= 0 && savedRatio <= 1) {
          setEdgeRatio(savedRatio);
        }
      }
      if (bubbleRef.current) {
        const rect = bubbleRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setBoxSize({ w: rect.width, h: rect.height });
        }
      }
    }, 0);

    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", handleResize);

    return () => {
      clearInterval(moodTimer);
      clearTimeout(initTimer);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  if (isDrawerOpen) return null;

  const current = FUNNY_ROTATION[stepIdx];

  function getSafeBounds(sizeOverride?: { w: number; h: number }) {
    const w = viewport?.w || 390;
    const h = viewport?.h || 844;
    const bw = sizeOverride?.w ?? boxSize.w;
    const bh = sizeOverride?.h ?? boxSize.h;
    const minX = EDGE_PAD;
    const maxX = Math.max(minX, w - bw - EDGE_PAD);
    const minY = TOP_SAFE;
    const maxY = Math.max(minY, h - bh - BOTTOM_SAFE);
    return { w, h, bw, bh, minX, maxX, minY, maxY };
  }

  function getDockedCoords(sizeOverride?: { w: number; h: number }): {
    x: number;
    y: number;
  } {
    const { minX, maxX, minY, maxY } = getSafeBounds(sizeOverride);
    const r = clamp(edgeRatio, 0, 1);
    if (side === "left") {
      return { x: minX, y: minY + r * (maxY - minY) };
    }
    if (side === "right") {
      return { x: maxX, y: minY + r * (maxY - minY) };
    }
    if (side === "top") {
      return { x: minX + r * (maxX - minX), y: minY };
    }
    return { x: minX + r * (maxX - minX), y: maxY };
  }

  const docked = getDockedCoords();
  const activePos = dragPos ?? docked;

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("[data-side-btn]")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const measured =
      rect.width > 0 && rect.height > 0
        ? { w: rect.width, h: rect.height }
        : boxSize;
    if (rect.width > 0 && rect.height > 0) {
      setBoxSize(measured);
    }
    const startCoords = getDockedCoords(measured);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startBoxX: startCoords.x,
      startBoxY: startCoords.y,
      lastBoxX: startCoords.x,
      lastBoxY: startCoords.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.startX;
    const dy = e.clientY - origin.startY;
    if (!origin.moved && Math.hypot(dx, dy) > 8) {
      origin.moved = true;
    }
    if (origin.moved) {
      const { minX, maxX, minY, maxY } = getSafeBounds();
      const nextX = clamp(origin.startBoxX + dx, minX, maxX);
      const nextY = clamp(origin.startBoxY + dy, minY, maxY);
      origin.lastBoxX = nextX;
      origin.lastBoxY = nextY;
      setDragPos({ x: nextX, y: nextY });
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    dragOriginRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }

    if (origin.moved) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);

      const { bw, bh, minX, maxX, minY, maxY } = getSafeBounds();
      const boxX = origin.lastBoxX;
      const boxY = origin.lastBoxY;
      const cx = boxX + bw / 2;
      const cy = boxY + bh / 2;

      // Snap strictly to the nearest perimeter side so it never stays in the center
      const distLeft = cx - minX;
      const distRight = maxX + bw - cx;
      const distTop = cy - minY;
      const distBottom = maxY + bh - cy;
      const minDist = Math.min(distLeft, distRight, distTop, distBottom);

      let nextSide: AiDockSide = "bottom";
      let nextRatio = edgeRatio;

      if (minDist === distLeft) {
        nextSide = "left";
        nextRatio = clamp((boxY - minY) / Math.max(1, maxY - minY), 0, 1);
      } else if (minDist === distRight) {
        nextSide = "right";
        nextRatio = clamp((boxY - minY) / Math.max(1, maxY - minY), 0, 1);
      } else if (minDist === distTop) {
        nextSide = "top";
        nextRatio = clamp((boxX - minX) / Math.max(1, maxX - minX), 0, 1);
      } else {
        nextSide = "bottom";
        nextRatio = clamp((boxX - minX) / Math.max(1, maxX - minX), 0, 1);
      }

      setEdgeRatio(nextRatio);
      if (typeof window !== "undefined") {
        localStorage.setItem(EDGE_RATIO_STORAGE_KEY, String(nextRatio));
      }
      onChangeSide?.(nextSide);
    }
    setDragPos(null);
  }

  const cycleNextSide = () => {
    const idx = SIDE_CYCLE.indexOf(side);
    const next = SIDE_CYCLE[(idx + 1) % SIDE_CYCLE.length];
    onChangeSide?.(next);
  };

  // Fallback class before client viewport mounts (SSR-safe)
  const fallbackPosClass =
    side === "top"
      ? "top-[68px] right-2"
      : side === "left"
      ? "top-1/2 -translate-y-1/2 left-2"
      : side === "right"
      ? "top-1/2 -translate-y-1/2 right-2"
      : "bottom-[76px] right-2";

  return (
    <motion.div
      ref={bubbleRef}
      style={
        viewport
          ? {
              position: "fixed",
              left: 0,
              top: 0,
              zIndex: 600,
            }
          : undefined
      }
      animate={
        viewport
          ? { x: activePos.x, y: activePos.y }
          : undefined
      }
      transition={
        dragPos
          ? { duration: 0 }
          : { type: "spring", stiffness: 420, damping: 32 }
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={() => {
        if (!suppressClickRef.current) onOpen();
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label="Open AI Assistant (drag to move along any side)"
      className={`${
        viewport ? "" : `fixed z-[600] ${fallbackPosClass}`
      } pointer-events-auto flex flex-col items-center cursor-grab active:cursor-grabbing touch-none select-none`}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={current.line}
          initial={{ opacity: 0, y: 6, scale: 0.85 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.9 }}
          transition={{ duration: 0.25 }}
          className="mb-0.5 flex items-center gap-1 whitespace-nowrap rounded-2xl bg-slate-950/90 px-2 py-0.5 text-[10px] font-bold text-white shadow-lg border border-white/15 backdrop-blur-xs"
        >
          <span>{current.line}</span>
          {onChangeSide && (
            <button
              type="button"
              data-side-btn="true"
              onClick={(e) => {
                e.stopPropagation();
                cycleNextSide();
              }}
              title="Move AI Assistant to another side (or drag along any side)"
              className="ml-0.5 rounded-full bg-white/15 hover:bg-white/30 p-0.5 text-emerald-300"
            >
              <Move className="h-2.5 w-2.5" />
            </button>
          )}
        </motion.div>
      </AnimatePresence>

      <MascotFace3D
        mood={current.mood}
        size={56}
        isWalking={!dragPos}
        facingLeft={side !== "left"}
        isAdmin={isAdmin}
      />
    </motion.div>
  );
}
