import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A pretend browser: localStorage with an optional size limit, and a pretend /api/understand.
function fakeStorage(limit = Infinity) {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new DOMException("full", "QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}

async function freshModules(storage: ReturnType<typeof fakeStorage>) {
  vi.resetModules();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", fakeStorage());
  vi.stubGlobal("window", { localStorage: storage, addEventListener() {}, removeEventListener() {} });
  storage.setItem("khana-khata:owner-password", "test-owner");
  return { process: await import("./process"), store: await import("./store") };
}

const now = () => new Date().toISOString();

describe("messages that can't be read", () => {
  afterEach(() => vi.unstubAllGlobals());

  let calls: number;
  beforeEach(() => {
    calls = 0;
  });

  it("keeps a message the AI refuses for the owner, instead of retrying it forever", async () => {
    const { process, store } = await freshModules(fakeStorage());
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response(JSON.stringify({ error: "That message is too long." }), { status: 400 });
    });
    const before = store.getState().messages.length;
    const result = await process.processMessage({ phone: "9000000001", receivedAt: now(), text: "x".repeat(4090), source: "telegram" });
    expect(result.ok).toBe(true); // the queue moves on
    const kept = store.getState().messages.at(-1)!;
    expect(store.getState().messages.length).toBe(before + 1);
    expect(kept.outcomes[0].status).toBe("attention");
    expect(kept.text.length).toBeLessThanOrEqual(4001);
  });

  it("still stops and retries when the problem may pass (AI busy, no internet)", async () => {
    const { process } = await freshModules(fakeStorage());
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "busy" }), { status: 502 }));
    const result = await process.processMessage({ phone: "9000000001", receivedAt: now(), text: "aaj lunch nahi" });
    expect(result.ok).toBe(false);
  });

  it("stops sending one person's messages to the AI after 20 in an hour", async () => {
    const { process, store } = await freshModules(fakeStorage());
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response(JSON.stringify({ error: "nope" }), { status: 400 });
    });
    for (let i = 0; i < 25; i++) await process.processMessage({ phone: "9000000002", receivedAt: now(), text: `spam ${i}` });
    expect(calls).toBe(20);
    expect(store.getState().messages.filter((m) => m.phone === "9000000002")).toHaveLength(25); // all still shown
  });
});

describe("browser storage filling up", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drops photos from the oldest messages so changes are still saved", async () => {
    const storage = fakeStorage();
    const { store } = await freshModules(storage);
    const base = store.getState();
    const photo = `data:image/jpeg;base64,${"A".repeat(50_000)}`;
    const withPhotos = {
      ...base,
      messages: [1, 2, 3].map((n) => ({ id: `p${n}`, phone: "9000000003", receivedAt: `2026-12-0${n}T10:00:00.000Z`, text: `photo ${n}`, image: photo, outcomes: [] })),
    };
    const size = JSON.stringify(withPhotos).length;
    // Room for everything except about one and a half photos.
    const { store: tight } = await freshModules(Object.assign(storage, fakeStorage(size - 75_000)));
    tight.setState({ ...withPhotos, tgOffset: 42 });

    const saved = JSON.parse(storage.getItem("tiffin-tracker:state:v2")!);
    expect(saved.tgOffset).toBe(42); // the change was saved
    expect(saved.messages.map((m: { image?: string }) => Boolean(m.image))).toEqual([false, false, true]); // oldest photos dropped first
    expect(saved.messages.map((m: { text: string }) => m.text)).toEqual(["photo 1", "photo 2", "photo 3"]); // text kept
  });
});
