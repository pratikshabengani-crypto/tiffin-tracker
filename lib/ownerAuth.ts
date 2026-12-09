import { timingSafeEqual } from "node:crypto";

// Server side: the routes that read customers' messages, use the AI key or show enquiries
// answer only when the request carries the owner password (OWNER_PASSWORD) in "x-owner-password".
// After 10 wrong passwords from one address in 15 minutes, that address is locked out for a while.

const FAIL_WINDOW_MS = 15 * 60_000;
const MAX_FAILS = 10;
const fails = new Map<string, number[]>();

const visitorOf = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

function samePassword(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Returns a response to send back when the request is not allowed, or null when it is.
export function requireOwner(request: Request): Response | null {
  const expected = process.env.OWNER_PASSWORD;
  if (!expected) return Response.json({ error: "OWNER_PASSWORD isn't set up for this app.", locked: true }, { status: 503 });

  const given = request.headers.get("x-owner-password") ?? "";
  if (!given) return Response.json({ error: "Owner password needed.", locked: true }, { status: 401 });

  const visitor = visitorOf(request);
  const now = Date.now();
  const recent = (fails.get(visitor) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
  if (recent.length >= MAX_FAILS) {
    return Response.json({ error: "Too many wrong passwords. Please try again in 15 minutes.", locked: true }, { status: 429 });
  }
  if (!samePassword(given, expected)) {
    recent.push(now);
    fails.set(visitor, recent);
    if (fails.size > 10_000) fails.delete(fails.keys().next().value!); // forget the oldest, keep the rest locked
    return Response.json({ error: "Wrong password.", locked: true }, { status: 401 });
  }
  return null;
}

// A simple per-address limit for routes that cost money (in memory, per server).
const hits = new Map<string, number[]>();
export function withinLimit(request: Request, name: string, max: number, windowMs: number): boolean {
  const key = `${name}:${visitorOf(request)}`;
  const now = Date.now();
  const times = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (times.length >= max) return false;
  times.push(now);
  hits.set(key, times);
  if (hits.size > 10_000) hits.clear();
  return true;
}
