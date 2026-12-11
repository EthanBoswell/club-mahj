import { describe, expect, it } from "vitest";
import type { NewSession, Session, SessionForm } from "@/lib/calendar";
import type { CalendarStore } from "@/lib/calendar-store";
import { addSessions, cancelSessions, editSession, restoreSession } from "@/lib/calendar-service";

function fakeCalendar(initial: Session[] = []) {
  const rows: Session[] = initial.map((s) => ({ ...s }));
  let n = 0;
  const store: CalendarStore & { rows: Session[] } = {
    rows,
    async between(from, to) { return rows.filter((s) => s.startsAt < to.toISOString() && s.endsAt > from.toISOString()); },
    async get(id) { return rows.find((s) => s.id === id) ?? null; },
    async add(list: NewSession[]) { for (const s of list) rows.push({ ...s, id: `new-${++n}`, status: "scheduled" }); },
    async update(id, f) { Object.assign(rows.find((s) => s.id === id)!, f); },
    async cancel(id, andLater) {
      const s = rows.find((r) => r.id === id);
      if (!s) return 0;
      const hit = rows.filter((r) => r.status === "scheduled" && (andLater && s.seriesId ? r.seriesId === s.seriesId && r.startsAt >= s.startsAt : r.id === id));
      hit.forEach((r) => (r.status = "cancelled"));
      return hit.length;
    },
  };
  return store;
}

const form = (over: Partial<SessionForm> = {}): SessionForm => ({
  kind: "open_play", title: "", date: "2026-12-01", start: "18:00", end: "21:00", tables: "3", productId: "", details: "", repeatWeeks: "1", ...over,
});

describe("calendar admin", () => {
  it("adds a weekly series and refuses a clash with it", async () => {
    const store = fakeCalendar();
    expect(await addSessions(store, form({ repeatWeeks: "4" }), "admin", () => "ser")).toEqual({ ok: true, message: "Added 4 weekly sessions." });
    expect(store.rows).toHaveLength(4);
    const clash = await addSessions(store, form({ date: "2026-12-15", start: "19:00", end: "20:00", tables: "1" }), "admin");
    expect(clash.ok).toBe(false);
    expect(clash.message).toMatch(/December 15/);
    expect(store.rows).toHaveLength(4);
  });

  it("puts a lesson on the lesson table during full open play, but only one lesson at a time", async () => {
    const store = fakeCalendar();
    await addSessions(store, form(), "admin");
    const lesson = form({ start: "19:00", end: "20:00", kind: "lesson" });
    expect((await addSessions(store, lesson, "admin")).ok).toBe(true);
    const second = await addSessions(store, form({ start: "19:30", end: "20:30", kind: "lesson" }), "admin");
    expect(second).toMatchObject({ ok: false, message: expect.stringMatching(/lesson table is already booked/) });
    expect(store.rows).toHaveLength(2);
  });

  it("edits one session without counting itself as a clash", async () => {
    const store = fakeCalendar();
    await addSessions(store, form({ repeatWeeks: "2" }), "admin", () => "ser");
    const r = await editSession(store, "new-1", { ...form(), start: "17:00", tables: "3" });
    expect(r.ok).toBe(true);
    expect(store.rows[0]).toMatchObject({ startsAt: "2026-12-01T22:00:00.000Z", tables: 3, seriesId: "ser" });
  });

  it("explains when an edit would drop below the tables already reserved", async () => {
    const store = fakeCalendar();
    await addSessions(store, form(), "admin");
    store.update = async () => { throw new Error("session update failed: 3 tables are already reserved for this session"); };
    expect(await editSession(store, "new-1", { ...form(), tables: "2" })).toEqual({
      ok: false, message: "Members have already reserved 3 tables for this session, so it needs at least 3.",
    });
  });

  it("cancels one, or this and later in the series, and can restore", async () => {
    const store = fakeCalendar();
    await addSessions(store, form({ repeatWeeks: "3" }), "admin", () => "ser");
    expect((await cancelSessions(store, "new-2", true)).message).toBe("Cancelled 2 sessions.");
    expect(store.rows.map((s) => s.status)).toEqual(["scheduled", "cancelled", "cancelled"]);
    expect((await cancelSessions(store, "new-2", false)).ok).toBe(false);
    expect((await restoreSession(store, "new-2")).ok).toBe(true);
    expect(store.rows[1].status).toBe("scheduled");
  });

  it("won't restore a session whose tables were given away", async () => {
    const store = fakeCalendar();
    await addSessions(store, form(), "admin");
    await cancelSessions(store, "new-1", false);
    await addSessions(store, form({ kind: "set_table" }), "admin");
    expect((await restoreSession(store, "new-1")).ok).toBe(false);
  });
});
