"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Loader2, MapPin, Trash2, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ConvoyAnimation } from "@/components/ConvoyAnimation";

const SAVED_LOGIN_KEY = "hometour_saved_login_v1";

interface SavedLogin {
  username: string;
  password: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [hasSavedInfo, setHasSavedInfo] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = localStorage.getItem(SAVED_LOGIN_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as SavedLogin;
          if (parsed?.username) {
            setUsername(parsed.username);
            setPassword(parsed.password || "");
            setHasSavedInfo(true);
            setRememberMe(true);
          }
        }
      } catch {
        // Ignore storage read errors
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function clearSavedLogin() {
    localStorage.removeItem(SAVED_LOGIN_KEY);
    setHasSavedInfo(false);
    setUsername("");
    setPassword("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError("Please enter both username and password.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const email = `${cleanUsername.toLowerCase()}@hometour.app`;
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError || !data.user) {
        setError("Invalid username or password. Please check with your admin.");
        setLoading(false);
        return;
      }

      if (rememberMe) {
        localStorage.setItem(
          SAVED_LOGIN_KEY,
          JSON.stringify({ username: cleanUsername, password })
        );
      } else {
        localStorage.removeItem(SAVED_LOGIN_KEY);
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-dvh bg-slate-950 text-white flex flex-col justify-center px-4 py-6 pt-safe pb-safe">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/30">
              <MapPin className="h-5 w-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Home Tour
              </h1>
              <p className="text-xs text-slate-400">
                Live Batch Trip &amp; Convoy Tracker
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 border border-white/10">
            Batch Portal
          </span>
        </div>

        <ConvoyAnimation />

        <div className="rounded-3xl bg-white text-slate-900 p-5 sm:p-6 shadow-2xl">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Sign in</h2>
              <p className="text-xs text-slate-500">
                Enter your batch username &amp; password
              </p>
            </div>
            {hasSavedInfo && (
              <button
                type="button"
                onClick={clearSavedLogin}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 transition"
              >
                <Trash2 className="h-3 w-3" />
                Clear saved
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="username"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer select-none py-0.5">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Save login info on this device
              </span>
              <span className="text-[11px] text-slate-400">
                Auto-fills next time
              </span>
            </label>

            {error && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-3.5 text-sm font-semibold text-white shadow-lg shadow-slate-950/20 active:scale-[0.99] hover:bg-slate-800 disabled:opacity-60 transition"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Enter Home Tour"
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-[11px] text-slate-500">
          One unified login for Students &amp; Admin • Mobile optimized
        </p>
      </div>
    </main>
  );
}
