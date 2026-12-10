"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Send, ShieldCheck, X } from "lucide-react";
import type { UserRole } from "@/lib/types";
import {
  MascotFace3D,
  WalkingMascot3D,
  type AiDockSide,
  type MascotMood,
} from "@/components/WalkingMascot3D";

const SIDE_OPTIONS: Array<{ key: AiDockSide; label: string }> = [
  { key: "left", label: "⬅ Left" },
  { key: "top", label: "⬆ Top" },
  { key: "bottom", label: "⬇ Bottom" },
  { key: "right", label: "➡ Right" },
];

interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

type ProgressStageKey =
  | "checking"
  | "found"
  | "analyzing"
  | "structuring"
  | "executing"
  | "done";

interface AiProgressState {
  stage: ProgressStageKey;
  label: string;
  detail: string;
  progress: number;
}

const PROGRESS_MILESTONES: Array<{ key: ProgressStageKey; label: string }> = [
  { key: "checking", label: "Checking" },
  { key: "found", label: "Found" },
  { key: "analyzing", label: "Analyzing" },
  { key: "structuring", label: "Structuring" },
];

const STAGE_ORDER: Record<ProgressStageKey, number> = {
  checking: 0,
  found: 1,
  analyzing: 2,
  structuring: 3,
  executing: 4,
  done: 5,
};

const USER_QUICK_PROMPTS = [
  "What is the Day 1 schedule?",
  "What food is being served at each house?",
  "Which cars are live and who are the Car Heads?",
  "How do I update my home location link?",
];

const ADMIN_QUICK_PROMPTS = [
  "Which students haven't added a Google Map link?",
  "Show pending location requests",
  "Which stops are missing GPS pins or menus?",
  "Set announcement: Bus leaves at 8:30 AM sharp!",
  "Summarize cars, Car Heads & unassigned students",
];

interface AiAssistantDrawerProps {
  role: UserRole;
  onDataMutated?: () => void;
}

export function AiAssistantDrawer({
  role,
  onDataMutated,
}: AiAssistantDrawerProps) {
  const isAdmin = role === "admin";
  const [open, setOpen] = useState(false);
  const [dockSide, setDockSide] = useState<AiDockSide>("bottom");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [progressState, setProgressState] = useState<AiProgressState | null>(null);
  const [streamingReply, setStreamingReply] = useState("");
  const [headerMood, setHeaderMood] = useState<MascotMood>("cool");
  const [messages, setMessages] = useState<AiMessage[]>(() => [
    {
      role: "assistant",
      content: isAdmin
        ? "Hey Admin! I'm your 3D Home Tour Copilot. Ask me anything OR tell me to approve location requests, add menu dishes, create stops/cars, update announcements, or add students!"
        : "Hey! I'm your walking Home Tour buddy. Ask me about the schedule, house stops, food menus, or live cars!",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const saved =
        typeof window !== "undefined"
          ? (localStorage.getItem("hometour_ai_dock_side") as AiDockSide | null)
          : null;
      if (
        saved === "bottom" ||
        saved === "right" ||
        saved === "left" ||
        saved === "top"
      ) {
        setDockSide(saved);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  function updateDockSide(next: AiDockSide) {
    setDockSide(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("hometour_ai_dock_side", next);
    }
  }

  async function askAi(promptText: string) {
    const clean = promptText.trim();
    if (!clean || loading) return;

    const nextMessages: AiMessage[] = [
      ...messages,
      { role: "user", content: clean },
    ];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);
    setStreamingReply("");
    setProgressState({
      stage: "checking",
      label: "Checking",
      detail: "Connecting to live trip database, GPS convoy & menus...",
      progress: 12,
    });
    setHeaderMood("thinking");

    setTimeout(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    }, 50);

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Assistant unavailable right now");
        }
        if (data.didMutate) {
          onDataMutated?.();
        }
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.reply },
        ]);
      } else {
        if (!res.ok || !res.body) {
          throw new Error("Assistant unavailable right now");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalReply = "";
        let finalDidMutate = false;

        const handleNdjsonLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          const event = JSON.parse(trimmed) as {
            type?: string;
            stage?: ProgressStageKey;
            label?: string;
            detail?: string;
            progress?: number;
            content?: string;
            reply?: string;
            didMutate?: boolean;
            error?: string;
          };

          if (event.type === "stage" && event.stage) {
            setProgressState({
              stage: event.stage,
              label: event.label || "Working",
              detail: event.detail || "",
              progress: typeof event.progress === "number" ? event.progress : 50,
            });
          } else if (event.type === "delta" && typeof event.content === "string") {
            setStreamingReply(event.content);
            if (typeof event.progress === "number") {
              setProgressState((prev) =>
                prev
                  ? {
                      ...prev,
                      progress: Math.max(prev.progress, event.progress || prev.progress),
                    }
                  : {
                      stage: "structuring",
                      label: "Structuring",
                      detail: "Structuring crisp mobile-friendly answer...",
                      progress: event.progress || 78,
                    }
              );
            }
          } else if (event.type === "done") {
            finalReply = event.reply || "";
            finalDidMutate = Boolean(event.didMutate);
          } else if (event.type === "error") {
            throw new Error(event.error || "Assistant unavailable right now");
          }

          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            handleNdjsonLine(line);
          }
        }
        if (buffer.trim()) {
          handleNdjsonLine(buffer);
        }

        if (!finalReply) {
          throw new Error("Empty response from assistant");
        }
        if (finalDidMutate) {
          onDataMutated?.();
        }
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: finalReply },
        ]);
      }

      setHeaderMood("happy");
      setTimeout(() => setHeaderMood("wink"), 2600);
    } catch (err) {
      setHeaderMood("surprised");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            err instanceof Error
              ? `Oops! ${err.message}`
              : "Oops, something went wrong.",
        },
      ]);
    } finally {
      setLoading(false);
      setStreamingReply("");
      setProgressState(null);
      setTimeout(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
      }, 50);
    }
  }

  const quickPrompts = isAdmin ? ADMIN_QUICK_PROMPTS : USER_QUICK_PROMPTS;

  const overlayPosClass =
    dockSide === "top"
      ? "items-start justify-center sm:p-4"
      : dockSide === "left"
      ? "items-stretch sm:items-center justify-start sm:p-4"
      : dockSide === "right"
      ? "items-stretch sm:items-center justify-end sm:p-4"
      : "items-end sm:items-center justify-center sm:p-4";

  const drawerShapeClass =
    dockSide === "top"
      ? "w-full max-w-md h-[80dvh] sm:h-[640px] rounded-b-3xl sm:rounded-3xl"
      : dockSide === "left"
      ? "w-[92vw] max-w-md h-dvh sm:h-[640px] rounded-r-3xl sm:rounded-3xl"
      : dockSide === "right"
      ? "w-[92vw] max-w-md h-dvh sm:h-[640px] rounded-l-3xl sm:rounded-3xl"
      : "w-full max-w-md h-[80dvh] sm:h-[640px] rounded-t-3xl sm:rounded-3xl";

  return (
    <>
      {/* 3D Walking Man Mascot Trigger (Movable to any side) */}
      <WalkingMascot3D
        onOpen={() => setOpen(true)}
        isAdmin={isAdmin}
        isDrawerOpen={open}
        side={dockSide}
        onChangeSide={updateDockSide}
      />

      {open && (
        <div
          className={`fixed inset-0 z-[900] bg-slate-950/55 backdrop-blur-xs flex ${overlayPosClass}`}
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`${drawerShapeClass} bg-white shadow-2xl flex flex-col overflow-hidden pb-safe`}
          >
            <div
              className={`px-4 py-3 text-white shrink-0 space-y-2 ${
                isAdmin
                  ? "bg-gradient-to-r from-slate-950 via-amber-950 to-slate-900"
                  : "bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="shrink-0 flex items-center justify-center rounded-2xl bg-white/10 p-1 border border-white/15">
                    <MascotFace3D
                      mood={loading ? "thinking" : headerMood}
                      size={32}
                      isWalking={false}
                      isAdmin={isAdmin}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold truncate">
                        {isAdmin ? "Admin AI Copilot" : "Tour Buddy AI"}
                      </h3>
                      {isAdmin && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 px-2 py-0.5 text-[9px] font-bold text-amber-300 border border-amber-400/30">
                          <ShieldCheck className="h-2.5 w-2.5" />
                          Full Admin
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-300 truncate">
                      {isAdmin
                        ? "Works across all Admin & User features"
                        : "Trip schedule, menus & live car info"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-full p-1.5 hover:bg-white/10"
                  aria-label="Close AI Assistant"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Side Switcher Bar */}
              <div className="flex items-center justify-between gap-1 rounded-2xl bg-white/10 p-1">
                <span className="px-2 text-[10px] font-semibold text-slate-200 shrink-0">
                  Position:
                </span>
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {SIDE_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => updateDockSide(opt.key)}
                      className={`rounded-xl px-2 py-0.5 text-[10px] font-bold transition ${
                        dockSide === opt.key
                          ? "bg-white text-slate-950 shadow-2xs"
                          : "text-slate-200 hover:bg-white/15"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 bg-slate-50 border-b border-slate-100 shrink-0">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => askAi(qp)}
                  disabled={loading}
                  className="shrink-0 rounded-full bg-white border border-slate-200 px-3 py-1 text-[11px] font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200"
                >
                  {qp}
                </button>
              ))}
            </div>

            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/50"
            >
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${
                    m.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === "user"
                        ? isAdmin
                          ? "bg-slate-900 text-white rounded-br-sm"
                          : "bg-indigo-600 text-white rounded-br-sm"
                        : "bg-white text-slate-800 border border-slate-200 rounded-bl-sm shadow-2xs"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {loading && streamingReply && (
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-800 border border-slate-200 shadow-2xs whitespace-pre-wrap">
                    {streamingReply}
                    <span className="inline-block ml-0.5 h-3.5 w-1.5 align-middle rounded-xs bg-indigo-500 animate-pulse" />
                  </div>
                </div>
              )}
              {loading && (
                <div
                  className={`rounded-2xl border p-3 shadow-xs space-y-2.5 ${
                    isAdmin
                      ? "bg-amber-50/70 border-amber-200/80"
                      : "bg-white border-indigo-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2
                        className={`h-3.5 w-3.5 shrink-0 animate-spin ${
                          isAdmin ? "text-amber-600" : "text-indigo-600"
                        }`}
                      />
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider truncate ${
                          isAdmin ? "text-amber-900" : "text-indigo-900"
                        }`}
                      >
                        {progressState?.label || "Checking"}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-bold tabular-nums shrink-0 ${
                        isAdmin ? "text-amber-700" : "text-indigo-600"
                      }`}
                    >
                      {progressState?.progress ?? 12}%
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ease-out ${
                        isAdmin
                          ? "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600"
                          : "bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-600"
                      }`}
                      style={{
                        width: `${Math.max(8, progressState?.progress ?? 12)}%`,
                      }}
                    />
                  </div>

                  <p className="text-[11px] font-medium text-slate-600 leading-snug">
                    {progressState?.detail ||
                      (isAdmin
                        ? "Checking trip records..."
                        : "Checking live trip details...")}
                  </p>

                  <div className="grid grid-cols-4 gap-1 pt-0.5">
                    {PROGRESS_MILESTONES.map((step) => {
                      const activeRank =
                        STAGE_ORDER[progressState?.stage || "checking"];
                      const stepRank = STAGE_ORDER[step.key];
                      const isDone = activeRank > stepRank;
                      const isActive = activeRank === stepRank;
                      return (
                        <div
                          key={step.key}
                          className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[9.5px] font-bold transition-colors ${
                            isDone
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                              : isActive
                              ? isAdmin
                                ? "bg-amber-100 text-amber-900 border border-amber-300"
                                : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                              : "bg-slate-100/80 text-slate-400 border border-transparent"
                          }`}
                        >
                          {isDone ? (
                            <Check className="h-2.5 w-2.5 shrink-0" />
                          ) : (
                            <span
                              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                isActive
                                  ? isAdmin
                                    ? "bg-amber-600 animate-pulse"
                                    : "bg-indigo-600 animate-pulse"
                                  : "bg-slate-300"
                              }`}
                            />
                          )}
                          <span className="truncate">{step.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askAi(input);
              }}
              className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isAdmin
                    ? "Ask or command (e.g. 'Add Biryani to Stop 1')..."
                    : "Ask about schedule, menus, cars..."
                }
                className="flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
