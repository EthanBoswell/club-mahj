import { randomUUID } from "node:crypto";
import { sessionsFromForm, tableClash, type SessionForm } from "./calendar";
import type { CalendarStore } from "./calendar-store";

export type Result = { ok: boolean; message: string };

/** Adds one session, or a weekly series, after checking the club's 4 tables. */
export async function addSessions(store: CalendarStore, form: SessionForm, adminId: string, newId: () => string = randomUUID): Promise<Result> {
  const sessions = sessionsFromForm(form, newId);
  if (typeof sessions === "string") return { ok: false, message: sessions };
  const from = new Date(sessions[0].startsAt);
  const to = new Date(sessions[sessions.length - 1].endsAt);
  const clash = tableClash(await store.between(from, to), sessions);
  if (clash) return { ok: false, message: clash };
  await store.add(sessions, adminId);
  return { ok: true, message: sessions.length > 1 ? `Added ${sessions.length} weekly sessions.` : "Session added." };
}

/** Changes one session (its series stays the same), after checking the club's 4 tables. */
export async function editSession(store: CalendarStore, id: string, form: Omit<SessionForm, "repeatWeeks">): Promise<Result> {
  const current = await store.get(id);
  if (!current) return { ok: false, message: "That session was not found." };
  const parsed = sessionsFromForm({ ...form, repeatWeeks: "1" }, () => "");
  if (typeof parsed === "string") return { ok: false, message: parsed };
  const next = { ...parsed[0], seriesId: current.seriesId };
  const clash = tableClash(await store.between(new Date(next.startsAt), new Date(next.endsAt)), [next], id);
  if (clash) return { ok: false, message: clash };
  try {
    await store.update(id, next);
  } catch (e) {
    // The database refuses to drop below the tables members have already reserved.
    const reserved = /(\d+) tables are already reserved/.exec((e as Error).message);
    if (reserved) return { ok: false, message: `Members have already reserved ${reserved[1]} tables for this session, so it needs at least ${reserved[1]}.` };
    throw e;
  }
  return { ok: true, message: "Session updated." };
}

export async function cancelSessions(store: CalendarStore, id: string, andLater: boolean): Promise<Result> {
  const n = await store.cancel(id, andLater);
  if (n === 0) return { ok: false, message: "Nothing to cancel: it may already be cancelled." };
  return { ok: true, message: n > 1 ? `Cancelled ${n} sessions.` : "Session cancelled." };
}

/** Puts a cancelled session back, if its tables are still free. */
export async function restoreSession(store: CalendarStore, id: string): Promise<Result> {
  const s = await store.get(id);
  if (!s || s.status !== "cancelled") return { ok: false, message: "That session isn't cancelled." };
  const clash = tableClash(await store.between(new Date(s.startsAt), new Date(s.endsAt)), [s], id);
  if (clash) return { ok: false, message: clash };
  await store.update(id, { status: "scheduled" });
  return { ok: true, message: "Session restored." };
}
