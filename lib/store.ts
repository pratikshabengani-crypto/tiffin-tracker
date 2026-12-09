import { demoState } from "./demo/seed";
import type { AppState } from "./state";

// The whole app state lives in this browser's localStorage. React reads it through
// useSyncExternalStore(subscribe, getState, getState).
const STORAGE_KEY = "tiffin-tracker:state:v2";

let cachedRaw: string | null = null;
let cached: AppState | null = null;
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // private mode or blocked storage: fall back to memory
  }
}

function parse(raw: string): AppState | null {
  try {
    const value = JSON.parse(raw);
    return value && value.version === 3 && Array.isArray(value.customers) ? (value as AppState) : null;
  } catch {
    return null;
  }
}

export function getState(): AppState {
  const raw = readRaw();
  if (raw !== null && raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  // Sample data is only created the first time. After that, everything the owner changes
  // (payments marked paid, settled messages…) is kept until she presses "Reset demo data".
  if (!cached) save(demoState());
  return cached!;
}

// Store without telling React (safe while React is reading the state).
function save(next: AppState): void {
  // The browser only keeps about 5 MB per site. If it's full (usually from photos), drop the
  // photos of the oldest messages, keeping their text, until it fits: payments and settled
  // messages must never be lost just because someone sent a lot of pictures.
  let state = next;
  for (;;) {
    cached = state;
    cachedRaw = JSON.stringify(state);
    try {
      window.localStorage.setItem(STORAGE_KEY, cachedRaw);
      return;
    } catch (error) {
      const full = error instanceof DOMException && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
      if (!full) return; // storage blocked (e.g. private mode): still works for this visit
      const oldest = [...state.messages].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)).find((m) => m.image);
      if (!oldest) return; // nothing left to shrink: still works for this visit, just not after a reload
      state = { ...state, messages: state.messages.map((m) => (m === oldest ? { ...m, image: undefined } : m)) };
    }
  }
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener); // changes from other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function setState(next: AppState): void {
  save(next);
  listeners.forEach((listener) => listener());
}

export function updateState(change: (state: AppState) => AppState): void {
  setState(change(getState()));
}

export function resetDemo(): void {
  setState(demoState());
}
