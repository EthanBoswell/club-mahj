import { describe, expect, it } from "vitest";
import { CLUB_TZ, fmtWhen, parseClubLocal } from "@/lib/time";

// Node 22 puts a narrow no-break space before AM/PM; compare with plain spaces.
const plain = (s: string) => s.replace(/[  ]/g, " ");
const iso = (d: Date | null) => d?.toISOString();

describe("the club time zone", () => {
  it("is Eastern", () => {
    expect(CLUB_TZ).toBe("America/New_York");
  });
});

describe("parseClubLocal", () => {
  it("reads winter times as Eastern Standard Time (UTC-5)", () => {
    expect(iso(parseClubLocal("2026-12-05T18:00"))).toBe("2026-12-05T23:00:00.000Z");
  });

  it("reads summer times as Eastern Daylight Time (UTC-4)", () => {
    expect(iso(parseClubLocal("2026-07-04T18:00"))).toBe("2026-07-04T22:00:00.000Z");
  });

  it("gets daylight saving right for the game's date, not today's", () => {
    // A table typed in winter for a summer date must still use the summer offset.
    expect(iso(parseClubLocal("2027-06-15T19:30"))).toBe("2027-06-15T23:30:00.000Z");
    expect(iso(parseClubLocal("2027-01-15T19:30"))).toBe("2027-01-16T00:30:00.000Z");
  });

  it("handles the day the clocks go forward (March 8, 2026)", () => {
    expect(iso(parseClubLocal("2026-03-08T01:59"))).toBe("2026-03-08T06:59:00.000Z"); // still EST
    expect(iso(parseClubLocal("2026-03-08T03:00"))).toBe("2026-03-08T07:00:00.000Z"); // now EDT
  });

  it("moves a time that does not exist (2:30 AM on that day) forward an hour", () => {
    expect(iso(parseClubLocal("2026-03-08T02:30"))).toBe("2026-03-08T07:30:00.000Z"); // 3:30 AM EDT
  });

  it("handles the day the clocks go back (November 1, 2026)", () => {
    expect(iso(parseClubLocal("2026-11-01T00:30"))).toBe("2026-11-01T04:30:00.000Z"); // EDT
    expect(iso(parseClubLocal("2026-11-01T02:30"))).toBe("2026-11-01T07:30:00.000Z"); // EST
  });

  it("takes the first of a time that happens twice (1:30 AM when clocks go back)", () => {
    expect(iso(parseClubLocal("2026-11-01T01:30"))).toBe("2026-11-01T05:30:00.000Z"); // EDT
  });

  it("accepts seconds and surrounding spaces", () => {
    expect(iso(parseClubLocal(" 2026-12-05T18:00:30 "))).toBe("2026-12-05T23:00:30.000Z");
  });

  it.each(["", "garbage", "2026-12-05", "2026-12-05 18:00", "2026-02-31T10:00", "2026-13-01T10:00", "2026-12-05T24:00", "2026-12-05T18:60"])(
    "returns null for %j",
    (value) => expect(parseClubLocal(value)).toBeNull(),
  );

  it("works for other zones too", () => {
    expect(iso(parseClubLocal("2026-12-05T18:00", "UTC"))).toBe("2026-12-05T18:00:00.000Z");
    expect(iso(parseClubLocal("2026-12-05T18:00", "America/Los_Angeles"))).toBe("2026-12-06T02:00:00.000Z");
  });

  it("round-trips: what you type is what is shown", () => {
    for (const typed of ["2026-12-05T18:00", "2026-07-04T09:15", "2026-03-08T12:00", "2026-11-01T12:00", "2027-01-01T00:00"]) {
      const shown = plain(fmtWhen(parseClubLocal(typed)!.toISOString()));
      const [, hhText, mmText] = /T(\d{2}):(\d{2})$/.exec(typed)!;
      const hh = Number(hhText);
      const mm = Number(mmText);
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      expect(shown).toContain(`${h12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`);
    }
  });
});

describe("fmtWhen", () => {
  it("shows Eastern time with the zone name, not GMT", () => {
    expect(plain(fmtWhen("2026-12-05T23:00:00.000Z"))).toBe("Sat, Dec 5, 6:00 PM EST");
    expect(plain(fmtWhen("2026-07-04T22:00:00.000Z"))).toBe("Sat, Jul 4, 6:00 PM EDT");
  });

  it("shows the previous evening when UTC has already rolled into the next day", () => {
    // 9 PM Eastern is already 2 AM the next day in UTC. This is the case that looked wrong before.
    expect(plain(fmtWhen("2026-12-06T02:00:00.000Z"))).toBe("Sat, Dec 5, 9:00 PM EST");
  });

  it("does not depend on the computer's own time zone", () => {
    const before = process.env.TZ;
    try {
      for (const tz of ["UTC", "Asia/Tokyo", "America/Los_Angeles"]) {
        process.env.TZ = tz;
        expect(plain(fmtWhen("2026-12-05T23:00:00.000Z"))).toBe("Sat, Dec 5, 6:00 PM EST");
      }
    } finally {
      process.env.TZ = before;
    }
  });
});
