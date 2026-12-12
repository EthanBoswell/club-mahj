import { describe, expect, it } from "vitest";
import { calendarHref, canChangeTable, inviteUrl, reserveHref, reserveState } from "@/lib/reservations";

const NOW = new Date("2026-12-01T15:00:00.000Z");
const session = { kind: "open_play" as const, status: "scheduled" as const, startsAt: "2026-12-03T23:00:00.000Z", tables: 2 };
const member = { id: "m", standing: { kind: "active" as const, paidThrough: new Date("2026-12-20") } };

describe("reserving from the calendar", () => {
  it("offers members a table while some are left", () => {
    expect(reserveState(session, [{ gameId: "g1", hostId: "x" }], member, NOW)).toEqual({ kind: "reserve", left: 1 });
  });

  it("shows a member their own table instead", () => {
    expect(reserveState(session, [{ gameId: "g1", hostId: "m" }], member, NOW)).toEqual({ kind: "yours", gameId: "g1" });
  });

  it("is full when every table is reserved", () => {
    expect(reserveState(session, [{ gameId: "a", hostId: "x" }, { gameId: "b", hostId: "y" }], member, NOW)).toEqual({ kind: "full" });
  });

  it("asks visitors to sign in and tells non-members it's for members", () => {
    expect(reserveState(session, [], null, NOW)).toEqual({ kind: "sign_in", left: 2 });
    for (const kind of ["pending", "unpaid", "expired", "rejected"] as const) {
      const standing = (kind === "expired" ? { kind, paidThrough: new Date() } : { kind }) as never;
      expect(reserveState(session, [], { id: "n", standing }, NOW)).toEqual({ kind: "members_only", left: 2 });
    }
  });

  it("counts the grace days as a member", () => {
    const grace = { id: "m", standing: { kind: "grace" as const, paidThrough: new Date(), accessUntil: new Date() } };
    expect(reserveState(session, [], grace, NOW)?.kind).toBe("reserve");
  });

  it("stops once the session has started, and ignores other kinds and cancelled sessions", () => {
    expect(reserveState({ ...session, startsAt: "2026-12-01T14:00:00.000Z" }, [], member, NOW)).toEqual({ kind: "started" });
    expect(reserveState({ ...session, kind: "lesson" }, [], member, NOW)).toBeNull();
    expect(reserveState({ ...session, status: "cancelled" }, [], member, NOW)).toBeNull();
  });
});

describe("changing a table", () => {
  it("is allowed until 24 hours before it starts", () => {
    expect(canChangeTable("2026-12-02T15:00:01.000Z", NOW)).toBe(true);
    expect(canChangeTable("2026-12-02T15:00:00.000Z", NOW)).toBe(false);
    expect(canChangeTable("2026-12-02T10:00:00.000Z", NOW)).toBe(false);
  });

  it("builds the invite link", () => {
    expect(inviteUrl("https://clubmahj.com", "abc123")).toBe("https://clubmahj.com/t/abc123");
  });
});

describe("the reserve confirm page links", () => {
  it("sends Reserve to the confirm page, keeping the week", () => {
    expect(reserveHref("abc", "2026-11-29")).toBe("/calendar/reserve?session=abc&week=2026-11-29");
    expect(reserveHref("abc")).toBe("/calendar/reserve?session=abc");
  });

  it("sends Back and Cancel to the same calendar week, and ignores anything odd", () => {
    expect(calendarHref("2026-11-29")).toBe("/calendar?week=2026-11-29");
    expect(calendarHref("https://evil.example")).toBe("/calendar");
    expect(calendarHref(undefined)).toBe("/calendar");
  });
});

describe("admins reserving", () => {
  const admin = { id: "a", standing: { kind: "unpaid" as const }, admin: true };
  it("can reserve without a membership, and more than one table per session", () => {
    expect(reserveState(session, [], admin, NOW)).toEqual({ kind: "reserve", left: 2 });
    expect(reserveState(session, [{ gameId: "g1", hostId: "a" }], admin, NOW)).toEqual({ kind: "reserve", left: 1 });
  });
});

describe("club tables take seats like open play", () => {
  it("offers a seat at a club table, but not at a lesson", () => {
    const viewer = { id: "u1", standing: { kind: "active" } as any };
    const now = new Date("2026-12-01T00:00:00.000Z");
    expect(reserveState({ ...session, kind: "set_table" }, [], viewer, now)).toEqual({ kind: "reserve", left: 2 });
    expect(reserveState({ ...session, kind: "lesson" }, [], viewer, now)).toBeNull();
  });
});
