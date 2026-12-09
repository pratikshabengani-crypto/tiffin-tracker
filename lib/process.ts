import { applyMessage, findCustomer, normalizePhone, senderContext } from "./applyMessage";
import { toSmallJpeg } from "./image";
import type { MailboxMessage } from "./mailbox";
import { forgetOwnerPassword, ownerHeaders, ownerPassword } from "./ownerKey";
import { istDate } from "./rules/time";
import { getState, updateState } from "./store";
import type { Message } from "./state";
import type { Understanding } from "./understandSchema";

export type IncomingDraft = {
  phone: string;
  receivedAt: string;
  text: string;
  image?: string;
  source?: "whatsapp" | "telegram";
  profileName?: string;
};

// Sends one WhatsApp message to the AI, then applies its answer with the rules.
// Runs in the browser; the AI call itself happens on the server.
// A message the AI can't read the same way every time (too long, a broken photo) is kept for the
// owner and skipped, instead of being retried forever and holding up every message behind it.
// Errors that may pass (no internet, AI busy, out of credit) still stop and retry in a minute.
const MAX_AI_TEXT = 4000; // the server refuses longer text
// One sender can't use up the AI credit or fill the browser's storage by sending message after message.
const MAX_PER_SENDER_PER_HOUR = 20;

export async function processMessage(draft: IncomingDraft): Promise<{ ok: true; ms: number } | { ok: false; error: string }> {
  const phone = normalizePhone(draft.phone);
  const hourAgo = new Date(Date.now() - 60 * 60_000).toISOString();
  const recentFromSender = getState().messages.filter((m) => m.phone === phone && m.receivedAt >= hourAgo).length;
  if (recentFromSender >= MAX_PER_SENDER_PER_HOUR) {
    return keepUnread(draft, phone, `Not read by the AI: this person sent more than ${MAX_PER_SENDER_PER_HOUR} messages in an hour.`);
  }

  let image: string | undefined;
  try {
    image = draft.image ? await toSmallJpeg(draft.image) : undefined;
  } catch {
    return keepUnread(draft, phone, "The photo in this message couldn't be opened.");
  }

  const sender = senderContext(getState(), phone, istDate(draft.receivedAt));

  let data: { understanding?: Understanding; elapsedMs?: number; error?: string };
  try {
    const res = await fetch("/api/understand", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...ownerHeaders() },
      body: JSON.stringify({ text: draft.text.slice(0, MAX_AI_TEXT), image, receivedAt: draft.receivedAt, sender }),
    });
    data = await res.json();
    if (res.status === 400) return keepUnread(draft, phone, `The AI couldn't read this message (${data.error ?? "unreadable"}).`, image);
    if (!res.ok || !data.understanding) return { ok: false, error: data.error ?? "Something went wrong. Please try again." };
  } catch {
    return { ok: false, error: "Couldn't reach the app's server. Check your internet connection." };
  }

  const id = `msg-${Date.now().toString(36)}`;
  const ms = data.elapsedMs ?? 0;
  updateState((s) => {
    const next = applyMessage(s, { id, phone, receivedAt: draft.receivedAt, text: draft.text, image }, data.understanding!);
    return {
      ...next,
      // A stranger's message keeps what the AI understood, so it can be applied once they're added as a customer.
      messages: next.messages.map((m) =>
        m.id === id
          ? { ...m, aiMs: ms, source: draft.source, profileName: draft.profileName, understanding: m.senderName ? undefined : data.understanding }
          : m,
      ),
    };
  });
  return { ok: true, ms };
}

// Saves a message the AI didn't read, marked "Needs you", so the owner still sees it.
function keepUnread(draft: IncomingDraft, phone: string, reason: string, image?: string): { ok: true; ms: number } {
  updateState((s) => {
    const id = `msg-${Date.now().toString(36)}-${s.messages.length.toString(36)}`;
    const message: Message = {
      id,
      phone,
      senderName: findCustomer(s, phone)?.name,
      receivedAt: draft.receivedAt,
      text: draft.text.length > MAX_AI_TEXT ? `${draft.text.slice(0, MAX_AI_TEXT)}…` : draft.text,
      image,
      source: draft.source,
      profileName: draft.profileName,
      outcomes: [{ id: `${id}-o`, status: "attention", summary: "Read this message yourself", reason }],
    };
    return { ...s, messages: [...s.messages, message] };
  });
  return { ok: true, ms: 0 };
}

let telegramPausedUntil = 0;

// Picks up messages sent to the Telegram bot and processes them in order.
// Telegram is only told a message is handled once it has been processed here.
export async function pullTelegram(): Promise<{ connected: boolean; processed: number; error?: string; locked?: boolean }> {
  if (!ownerPassword()) return { connected: true, processed: 0, locked: true }; // owner hasn't unlocked this device yet
  if (Date.now() < telegramPausedUntil) return { connected: true, processed: 0 };

  const offset = getState().tgOffset ?? 0;
  let data: { connected?: boolean; messages?: MailboxMessage[]; next?: number; error?: string };
  try {
    const res = await fetch(`/api/telegram?offset=${offset}`, { headers: ownerHeaders() });
    data = await res.json();
    if (res.status === 401) {
      forgetOwnerPassword(); // wrong or changed password: ask again
      return { connected: true, processed: 0, locked: true };
    }
    if (!res.ok) throw new Error(data.error);
  } catch {
    telegramPausedUntil = Date.now() + 60_000;
    return { connected: true, processed: 0, error: "Couldn't check Telegram for messages." };
  }
  if (!data.connected) return { connected: false, processed: 0 };

  let processed = 0;
  for (const m of data.messages ?? []) {
    const result = await processMessage({ phone: m.from, receivedAt: m.receivedAt, text: m.text, image: m.image, source: "telegram", profileName: m.profileName });
    if (!result.ok) {
      // Ask again from this message next time.
      const updateId = Number(m.id.replace("tg-", ""));
      updateState((s) => ({ ...s, tgOffset: Math.max(s.tgOffset ?? 0, updateId) }));
      telegramPausedUntil = Date.now() + 60_000;
      return { connected: true, processed, error: result.error };
    }
    processed++;
  }
  // Everything handled (including skipped /start commands): move past them.
  if (data.next !== undefined && data.next > offset) updateState((s) => ({ ...s, tgOffset: data.next }));
  return { connected: true, processed };
}

let pausedUntil = 0;

// Picks up real WhatsApp messages waiting in the mailbox and processes them in order.
// Called every few seconds. If something fails (e.g. the AI key isn't set), it waits a
// minute before trying again, and the message stays in the mailbox until it works.
export async function pullWhatsApp(): Promise<{ connected: boolean; processed: number; error?: string }> {
  if (!ownerPassword()) return { connected: false, processed: 0 };
  if (Date.now() < pausedUntil) return { connected: true, processed: 0 };

  let data: { connected?: boolean; messages?: MailboxMessage[]; error?: string };
  try {
    const res = await fetch(`/api/inbox?after=${getState().waCursor ?? 0}`, { headers: ownerHeaders() });
    data = await res.json();
    if (res.status === 401) return { connected: false, processed: 0 };
    if (!res.ok) throw new Error(data.error);
  } catch {
    pausedUntil = Date.now() + 60_000;
    return { connected: true, processed: 0, error: "Couldn't check for WhatsApp messages." };
  }
  if (!data.connected) return { connected: false, processed: 0 };

  let processed = 0;
  for (const m of data.messages ?? []) {
    const result = await processMessage({ phone: m.from, receivedAt: m.receivedAt, text: m.text, image: m.image, source: "whatsapp", profileName: m.profileName });
    if (!result.ok) {
      pausedUntil = Date.now() + 60_000;
      return { connected: true, processed, error: result.error };
    }
    updateState((s) => ({ ...s, waCursor: (s.waCursor ?? 0) + 1 }));
    processed++;
  }
  return { connected: true, processed };
}
