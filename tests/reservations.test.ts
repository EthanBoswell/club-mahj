import { describe, expect, it } from "vitest";
import { canChangeTable, inviteUrl, reserveState } from "@/lib/reservations";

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
