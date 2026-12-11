import { describe, expect, it } from "vitest";
import { addDays, byDay, clubDate, isDate, sessionsFromForm, tableClash, weekOf, weekStart, type Session, type SessionForm } from "@/lib/calendar";

const form = (over: Partial<SessionForm> = {}): SessionForm => ({
  kind: "open_play", title: "", date: "2026-12-01", start: "18:00", end: "21:00",
  tables: "3", productId: "", details: "", repeatWeeks: "1", ...over,
});
const series = () => "series-1";

const session = (over: Partial<Session> = {}): Session => ({
  id: "s1", kind: "open_play", title: "Open play", startsAt: "2026-12-01T23:00:00.000Z", endsAt: "2026-12-02T02:00:00.000Z",
  tables: 2, productId: null, details: null, seriesId: null, status: "scheduled", ...over,
});

describe("club dates", () => {
  it("does calendar math on dates", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(weekStart("2026-12-03")).toBe("2026-11-29"); // a Thursday -> that Sunday
    expect(weekStart("2026-11-29")).toBe("2026-11-29");
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-12-01")).toBe(true);
  });

  it("uses Eastern time for which day a session is on", () => {
    expect(clubDate(new Date("2026-12-02T03:30:00Z"))).toBe("2026-12-01"); // 10:30 PM Eastern
  });

  it("covers a week from Sunday midnight to the next, Eastern", () => {
    const w = weekOf("2026-12-03");
    expect(w.days).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(w.from.toISOString()).toBe("2026-11-29T05:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-12-06T05:00:00.000Z");
  });

  it("groups sessions by their Eastern start day, in time order", () => {
    const late = session({ id: "late", startsAt: "2026-12-02T03:00:00.000Z" }); // Dec 1, 10 PM
    const early = session({ id: "early", startsAt: "2026-12-01T15:00:00.000Z" });
    const map = byDay([late, early], ["2026-12-01", "2026-12-02"]);
    expect(map.get("2026-12-01")!.map((s) => s.id)).toEqual(["early", "late"]);
    expect(map.get("2026-12-02")).toEqual([]);
  });
});

describe("the admin's session form", () => {
  it("makes one session in Eastern time, titled by its kind when left blank", () => {
    expect(sessionsFromForm(form(), series)).toEqual([{
      kind: "open_play", title: "Open play", tables: 3, productId: null, details: null, seriesId: null,
      startsAt: "2026-12-01T23:00:00.000Z", endsAt: "2026-12-02T02:00:00.000Z",
    }]);
  });

  it("repeats weekly as a series and keeps the clock time across daylight saving", () => {
    const out = sessionsFromForm(form({ date: "2027-03-02", repeatWeeks: "3" }), series) as { startsAt: string; seriesId: string | null }[];
    expect(out.map((s) => s.startsAt)).toEqual([
      "2027-03-02T23:00:00.000Z", "2027-03-09T23:00:00.000Z", // EST
      "2027-03-16T22:00:00.000Z", // EDT: still 6 PM Eastern
    ]);
    expect(new Set(out.map((s) => s.seriesId))).toEqual(new Set(["series-1"]));
  });

  it("links a lesson to an Academy course and drops the course for other kinds", () => {
    expect(sessionsFromForm(form({ kind: "lesson", productId: "mahj-101", tables: "1" }), series)).toMatchObject([{ productId: "mahj-101" }]);
    expect(sessionsFromForm(form({ kind: "open_play", productId: "mahj-101" }), series)).toMatchObject([{ productId: null }]);
    expect(sessionsFromForm(form({ kind: "lesson", productId: "membership-month" }), series)).toMatch(/Pick a course/);
  });

  it("always puts a lesson on the one lesson table", () => {
    expect(sessionsFromForm(form({ kind: "lesson", tables: "3" }), series)).toMatchObject([{ tables: 1 }]);
    expect(sessionsFromForm(form({ kind: "lesson", tables: "4" }), series)).toMatchObject([{ tables: 1 }]);
  });

  it.each([
    [{ kind: "party" }, /kind/],
    [{ date: "2026-13-01" }, /date/],
    [{ start: "25:00" }, /start and end/],
    [{ end: "17:00" }, /end after/],
    [{ tables: "4" }, /between 1 and 3/],
    [{ kind: "open_play", tables: "4" }, /between 1 and 3/],
    [{ tables: "0" }, /between 1 and 3/],
    [{ repeatWeeks: "27" }, /1 to 26/],
    [{ title: "x".repeat(81) }, /80/],
  ])("refuses %o", (over, msg) => {
    expect(sessionsFromForm(form(over as Partial<SessionForm>), series)).toMatch(msg);
  });
});

describe("the club's 3 tables", () => {
  const slot = (start: string, end: string, tables: number) => ({ startsAt: start, endsAt: end, tables });

  it("allows sessions that fit in the 3 tables", () => {
    expect(tableClash([session({ tables: 2 })], [slot("2026-12-01T23:00:00.000Z", "2026-12-02T01:00:00.000Z", 1)])).toBeNull();
  });

  it("refuses a fourth table and says how many are free", () => {
    const msg = tableClash([session({ tables: 2 })], [slot("2026-12-02T00:00:00.000Z", "2026-12-02T01:00:00.000Z", 2)]);
    expect(msg).toMatch(/Tuesday, December 1 at 7:00 PM: 2 of the club's 3 tables are already booked, so only 1 is free/);
  });

  it("only counts sessions that really overlap, and not cancelled ones", () => {
    const before = session({ id: "a", tables: 3, startsAt: "2026-12-01T20:00:00.000Z", endsAt: "2026-12-01T23:00:00.000Z" });
    const cancelled = session({ id: "b", tables: 3, status: "cancelled" });
    expect(tableClash([before, cancelled], [slot("2026-12-01T23:00:00.000Z", "2026-12-02T02:00:00.000Z", 3)])).toBeNull();
  });

  it("finds the busiest moment, not just the start", () => {
    const a = session({ id: "a", tables: 1, startsAt: "2026-12-01T23:00:00.000Z", endsAt: "2026-12-02T00:00:00.000Z" });
    const b = session({ id: "b", tables: 2, startsAt: "2026-12-02T01:00:00.000Z", endsAt: "2026-12-02T02:00:00.000Z" });
    expect(tableClash([a, b], [slot("2026-12-01T22:00:00.000Z", "2026-12-02T03:00:00.000Z", 2)])).toMatch(/8:00 PM: 2 of/);
  });

  it("leaves out the session being edited", () => {
    expect(tableClash([session({ tables: 3 })], [slot("2026-12-01T23:00:00.000Z", "2026-12-02T02:00:00.000Z", 3)], "s1")).toBeNull();
  });
});

describe("the lesson table", () => {
  const slot = (start: string, end: string, tables: number, kind: Session["kind"] = "open_play") => ({ startsAt: start, endsAt: end, tables, kind });
  const evening = ["2026-12-01T23:00:00.000Z", "2026-12-02T02:00:00.000Z"] as const;

  it("lets a lesson run while open play has all 3 tables", () => {
    expect(tableClash([session({ tables: 3 })], [slot(...evening, 1, "lesson")])).toBeNull();
  });

  it("never lets open play use the lesson table", () => {
    const lesson = session({ id: "l", kind: "lesson", tables: 1 });
    expect(tableClash([lesson], [slot(...evening, 3)])).toBeNull();
    expect(tableClash([lesson, session({ tables: 3 })], [slot(...evening, 1)])).toMatch(/3 of the club's 3 tables are already booked/);
  });

  it("allows only one lesson at a time", () => {
    const lesson = session({ id: "l", kind: "lesson", tables: 1 });
    expect(tableClash([lesson], [slot("2026-12-02T01:00:00.000Z", "2026-12-02T03:00:00.000Z", 1, "lesson")])).toMatch(/lesson table is already booked/);
    expect(tableClash([lesson], [slot("2026-12-02T02:00:00.000Z", "2026-12-02T03:00:00.000Z", 1, "lesson")])).toBeNull();
  });

  it("counts an older lesson saved with several tables as just the lesson table", () => {
    const old = session({ id: "l", kind: "lesson", tables: 3 });
    expect(tableClash([old], [slot(...evening, 3)])).toBeNull();
  });
});
