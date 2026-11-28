// The club runs on one time zone, so everyone sees the same time for the same table. The server
// runs in UTC, so without an explicit zone every time was shown in GMT.
export const CLUB_TZ = "America/New_York";

function wallClockParts(ms: number, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { y: n("year"), mo: n("month"), d: n("day"), h: n("hour"), mi: n("minute"), s: n("second") };
}

/** How far the zone's clock is ahead of UTC at this moment, in milliseconds (negative for the US). */
function offsetMs(ms: number, tz: string): number {
  const p = wallClockParts(ms, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/**
 * Turns what someone typed into a datetime-local box ("2026-12-05T18:00") into the real moment it
 * means in the club's time zone, daylight saving included. Returns null if it is not a real date.
 * A time that does not exist (the hour skipped when clocks go forward) moves forward an hour, and
 * a time that happens twice (when clocks go back) means the first one.
 */
export function parseClubLocal(value: string, tz: string = CLUB_TZ): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);

  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) return null;

  const guess = wall - offsetMs(wall, tz);
  const result = wall - offsetMs(guess, tz);
  const back = wallClockParts(result, tz);
  const matches = back.y === y && back.mo === mo && back.d === d && back.h === h && back.mi === mi;
  return new Date(matches ? result : guess);
}

/** "Sat, Dec 5, 6:00 PM EST": a time shown in the club's zone, with the zone named. */
export function fmtWhen(iso: string, tz: string = CLUB_TZ): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}
