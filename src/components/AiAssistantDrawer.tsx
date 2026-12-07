"use client";

import { useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles, X } from "lucide-react";

interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

const QUICK_PROMPTS = [
  "What is the Day 1 schedule?",
  "What food is being served at each house?",
  "Which cars are live and who are the Car Heads?",
  "How many stops are planned in total?",
];

export function AiAssistantDrawer() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: "assistant",
      content:
        "Hi! I'm your Home Tour AI Assistant. Ask me about the trip schedule, house stops, food menus, or car groups.",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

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

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Assistant unavailable right now");
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            err instanceof Error
              ? `Sorry, I ran into an error: ${err.message}`
              : "Sorry, something went wrong.",
        },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
      }, 50);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-22 right-4 z-[600] flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-xl shadow-indigo-600/30 active:scale-95 transition"
        aria-label="Open Home Tour AI Assistant"
      >
        <Sparkles className="h-4 w-4" />
        <span>AI Help</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[900] bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-[78dvh] sm:h-[620px] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl flex flex-col overflow-hidden pb-safe"
          >
            <div className="flex items-center justify-between bg-slate-950 px-4 py-3.5 text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Home Tour AI</h3>
                  <p className="text-[10px] text-slate-300">
                    Trip-aware • Privacy-safe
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

            <div className="flex gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 bg-slate-50 border-b border-slate-100 shrink-0">
              {QUICK_PROMPTS.map((qp) => (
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
                        ? "bg-indigo-600 text-white rounded-br-sm"
                        : "bg-white text-slate-800 border border-slate-200 rounded-bl-sm shadow-2xs"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  Checking trip details...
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
                placeholder="Ask about schedule, menus, cars..."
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
