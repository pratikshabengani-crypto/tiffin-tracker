import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";

// GET /api/enquiries → enquiries from the customer website's form, newest first.
// Only for the owner: needs OWNER_PASSWORD in the "x-owner-password" header.
// Reads Supabase with the secret key, which (unlike the website's key) is allowed past Row-Level Security.
export async function GET(request: Request) {
  await connection(); // always answer fresh, never a copy made at build time
  const password = process.env.OWNER_PASSWORD;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!password || !url || !key) return Response.json({ configured: false, enquiries: [] });

  if (!samePassword(request.headers.get("x-owner-password") ?? "", password)) {
    return Response.json({ error: "Wrong password." }, { status: 401 });
  }

  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/enquiries?select=*&order=created_at.desc&limit=500`, {
      headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return Response.json({ configured: true, enquiries: await res.json() });
  } catch (error) {
    console.error("[enquiries] couldn't read Supabase", error);
    return Response.json({ error: "Couldn't load enquiries right now." }, { status: 502 });
  }
}

function samePassword(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
