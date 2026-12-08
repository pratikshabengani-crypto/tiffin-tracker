"use client";

import { useState } from "react";
import { saveOwnerPassword } from "@/lib/ownerKey";

// Shown while this device doesn't have the owner password yet: messages from customers
// (and the AI that reads them) only work after she unlocks once.
export default function OwnerUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!password) return;
        saveOwnerPassword(password);
        setPassword("");
        onUnlock();
      }}
      className="space-y-2 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200"
    >
      <p className="text-sm font-semibold text-zinc-900">Messages are paused on this device</p>
      <p className="text-xs text-zinc-600">Enter the owner password once to start reading customers’ messages here.</p>
      <div className="flex gap-2">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          aria-label="Owner password"
          placeholder="Owner password"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
        />
        <button type="submit" className="rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">
          Unlock
        </button>
      </div>
    </form>
  );
}
