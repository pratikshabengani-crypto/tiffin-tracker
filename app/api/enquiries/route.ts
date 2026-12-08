import { connection } from "next/server";
import { requireOwner } from "@/lib/ownerAuth";

// GET /api/enquiries → enquiries from the customer website's form, newest first.
// Only for the owner: needs OWNER_PASSWORD in the "x-owner-password" header (repeated wrong guesses are locked out).
// Reads Supabase with the secret key, which (unlike the website's key) is allowed past Row-Level Security.
export async function GET(request: Request) {
  await connection(); // always answer fresh, never a copy made at build time
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!process.env.OWNER_PASSWORD || !url || !key) return Response.json({ configured: false, enquiries: [] });

  const denied = requireOwner(request);
  if (denied) return denied;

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
