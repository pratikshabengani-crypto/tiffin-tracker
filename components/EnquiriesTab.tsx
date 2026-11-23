"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDay, formatTime, istDate } from "@/lib/rules/time";
import { whatsappLink } from "@/lib/reminders";

// One row from the customer website's form (Supabase table `enquiries`).
type Enquiry = {
  id: number;
  created_at: string;
  name: string;
  email: string;
  phone: string | null;
  interest: string;
  message: string | null;
};

// Same choices as the website's form.
const INTEREST_LABELS: Record<string, string> = {
  lunch: "Lunch only plan",
  dinner: "Dinner only plan",
  lunch_dinner: "Lunch and dinner plan",
  breakfast_dinner: "Breakfast and dinner plan",
  all_three: "All three meals plan",
  single: "Single meals",
  question: "A question",
};

const PASSWORD_KEY = "khana-khata:owner-password";

type Load = { kind: "idle" | "loading" } | { kind: "locked"; error?: string } | { kind: "error"; message: string } | { kind: "off" } | { kind: "ok"; enquiries: Enquiry[] };

function savedPassword(): string | null {
  try {
    return sessionStorage.getItem(PASSWORD_KEY);
  } catch {
    return null;
  }
}

export default function EnquiriesTab() {
  const [load, setLoad] = useState<Load>(() => (savedPassword() ? { kind: "loading" } : { kind: "locked" }));
  const [typed, setTyped] = useState("");

  const fetchEnquiries = useCallback(async (password: string) => {
    setLoad({ kind: "loading" });
    try {
      const res = await fetch("/api/enquiries", { headers: { "x-owner-password": password } });
      const data = await res.json();
      if (res.status === 401) {
        sessionStorage.removeItem(PASSWORD_KEY);
        return setLoad({ kind: "locked", error: "That password isn’t right." });
      }
      if (!res.ok) return setLoad({ kind: "error", message: data.error ?? "Couldn’t load enquiries." });
      if (!data.configured) return setLoad({ kind: "off" });
      sessionStorage.setItem(PASSWORD_KEY, password);
      setLoad({ kind: "ok", enquiries: data.enquiries });
    } catch {
      setLoad({ kind: "error", message: "Couldn’t reach the app’s server. Check your internet connection." });
    }
  }, []);

  // Stay unlocked for this browser tab once the password was right.
  useEffect(() => {
    const saved = savedPassword();
    if (saved) void Promise.resolve().then(() => fetchEnquiries(saved));
  }, [fetchEnquiries]);

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-zinc-900">Enquiries</h1>
      <p className="text-sm text-zinc-500">People who filled in the form on your website.</p>
    </div>
  );

  if (load.kind === "locked") {
    return (
      <div className="space-y-3">
        {header}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void fetchEnquiries(typed);
          }}
          className="space-y-2 rounded-xl bg-white p-4 shadow-sm"
        >
          <label className="block text-sm font-medium text-zinc-800">
            Owner password
            <input
              type="password"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="current-password"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>
          {load.error && <p className="text-xs text-red-700">{load.error}</p>}
          <button type="submit" className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
            Show enquiries
          </button>
          <p className="text-xs text-zinc-500">Enquiries contain customers’ phone numbers and emails, so they’re password-protected.</p>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        {header}
        {load.kind === "ok" && (
          <button
            type="button"
            onClick={() => {
              const saved = sessionStorage.getItem(PASSWORD_KEY);
              if (saved) void fetchEnquiries(saved);
            }}
            className="shrink-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700"
          >
            Refresh
          </button>
        )}
      </div>

      {(load.kind === "loading" || load.kind === "idle") && <p className="text-sm text-zinc-500">Loading…</p>}
      {load.kind === "error" && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{load.message}</p>}
      {load.kind === "off" && (
        <p className="rounded-xl bg-white p-3 text-sm text-zinc-500 shadow-sm">
          Enquiries aren’t connected yet. Add SUPABASE_URL, SUPABASE_SECRET_KEY and OWNER_PASSWORD to the app’s settings.
        </p>
      )}
      {load.kind === "ok" && load.enquiries.length === 0 && <p className="text-sm text-zinc-500">No enquiries yet.</p>}

      {load.kind === "ok" && load.enquiries.length > 0 && (
        <ul className="space-y-2 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3 lg:space-y-0">
          {load.enquiries.map((e) => (
            <li key={e.id} className="rounded-xl bg-white p-4 shadow-sm">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-semibold text-zinc-900">{e.name}</span>
                <span className="shrink-0 text-xs text-zinc-500">
                  {formatDay(istDate(e.created_at))}, {formatTime(e.created_at)}
                </span>
              </div>
              <p className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                {INTEREST_LABELS[e.interest] ?? e.interest}
              </p>
              {e.message && <p className="mt-2 rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-800">{e.message}</p>}
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {e.phone && (
                  <a
                    href={whatsappLink(e.phone, `Hi ${e.name.split(" ")[0]}, thanks for your enquiry!`)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full bg-emerald-700 px-3 py-1.5 font-medium text-white"
                  >
                    WhatsApp {e.phone}
                  </a>
                )}
                <a href={`mailto:${e.email}`} className="rounded-full border border-zinc-300 px-3 py-1.5 text-zinc-700">
                  Email {e.email}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
