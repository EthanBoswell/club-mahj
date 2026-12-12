import { getProduct } from "./payments/catalog";
import { CLUB_TZ, parseClubLocal } from "./time";

/**
 * The club owns 3 tables for open play and club tables. Sessions at the same time can never take
 * more than this between them.
 */
export const CLUB_TABLES = 3;
/**
 * Plus a 4th table kept just for lessons and classes. A lesson always takes this table, so it never
 * uses one of the 3 above, and open play can never use it. Only one lesson can run at a time.
 */
export const LESSON_TABLES = 1;
export const MAX_REPEAT_WEEKS = 26;

/** Session kinds people take seats at, one tap, from the calendar: open play and club tables. Lessons are booked. */
export const hasSeats = (kind: SessionKind) => kind === "open_play" || kind === "set_table";

export type SessionKind = "open_play" | "set_table" | "lesson";

export const KIND_LABEL: Record<SessionKind, string> = {
  open_play: "Open play",
  set_table: "Club table",
  lesson: "Lesson or class",
};

export const KIND_HELP: Record<SessionKind, string> = {
  open_play: "Open tables members can reserve to play with friends.",
  set_table: "A table the club runs at a set time. Press Take a seat to play.",
  lesson: "A private lesson or class on the lesson table, booked and paid for from the calendar.",
};

export type Session = {
  id: string;
  kind: SessionKind;
  title: string;
  startsAt: string;
  endsAt: string;
  tables: number;
  productId: string | null;
  details: string | null;
  seriesId: string | null;
  status: "scheduled" | "cancelled";
};

export type NewSession = Omit<Session, "id" | "status">;

// ---------- Club-time dates ----------

const DAY_MS = 86400000;

/** "2026-12-05": the club's calendar date for a moment. */
export function clubDate(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: CLUB_TZ });
}

/** Adds whole days to a "YYYY-MM-DD" date (pure calendar math, so daylight saving can't shift it). */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Sunday that starts the week holding this date. */
export function weekStart(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return addDays(ymd, -new Date(Date.UTC(y, m - 1, d)).getUTCDay());
}

export const isDate = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

/** The seven dates of a week, Sunday first, and the moments the week starts and ends in club time. */
export function weekOf(ymd: string): { days: string[]; from: Date; to: Date } {
  const start = weekStart(ymd);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return { days, from: parseClubLocal(`${start}T00:00`)!, to: parseClubLocal(`${addDays(start, 7)}T00:00`)! };
}

/** Sessions grouped under the club date they start on, earliest first. */
export function byDay(sessions: Session[], days: string[]): Map<string, Session[]> {
  const map = new Map<string, Session[]>(days.map((d) => [d, []]));
  for (const s of [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) map.get(clubDate(new Date(s.startsAt)))?.push(s);
  return map;
}

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: CLUB_TZ, hour: "numeric", minute: "2-digit" });

export const fmtDay = (ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

// ---------- The admin's form ----------

export type SessionForm = {
  kind: string; title: string; date: string; start: string; end: string;
  tables: string; productId: string; details: string; repeatWeeks: string;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Checks the admin's form and turns it into sessions, one per week when it repeats. Times are the
 * club's (Eastern) and each week is worked out from its own date, so a series keeps its clock time
 * across daylight saving. Returns an error message, or the sessions to add.
 */
export function sessionsFromForm(f: SessionForm, seriesId: () => string): NewSession[] | string {
  const kind = f.kind as SessionKind;
  if (!(kind in KIND_LABEL)) return "Pick what kind of session this is.";
  const title = f.title.trim() || KIND_LABEL[kind];
  if (title.length > 80) return "Keep the title under 80 characters.";
  if (!isDate(f.date)) return "Pick a date.";
  if (!TIME.test(f.start) || !TIME.test(f.end)) return "Pick a start and end time.";
  if (f.end <= f.start) return "The session must end after it starts, on the same day.";
  // Lessons always take the lesson table, whatever the form says.
  const tables = kind === "lesson" ? LESSON_TABLES : Number(f.tables);
  if (!Number.isInteger(tables) || tables < 1 || tables > CLUB_TABLES) return `Pick between 1 and ${CLUB_TABLES} tables.`;
  const productId = kind === "lesson" ? f.productId.trim() || null : null;
  if (productId && !getProduct(productId)) return "Pick a course for this lesson.";
  const weeks = Number(f.repeatWeeks || 1);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_REPEAT_WEEKS) return `Repeat for 1 to ${MAX_REPEAT_WEEKS} weeks.`;

  const series = weeks > 1 ? seriesId() : null;
  return Array.from({ length: weeks }, (_, i) => {
    const day = addDays(f.date, i * 7);
    return {
      kind, title, tables, productId, seriesId: series,
      details: f.details.trim() || null,
      startsAt: parseClubLocal(`${day}T${f.start}`)!.toISOString(),
      endsAt: parseClubLocal(`${day}T${f.end}`)!.toISOString(),
    };
  });
}

/**
 * Makes sure adding (or changing) sessions never books more tables than the club has at once.
 * Lessons are checked against the lesson table only; everything else against the club's 3 tables,
 * so the two never take from each other.
 * `existing` is every scheduled session that could overlap; `ignore` leaves out the one being edited.
 * Returns an error naming the first clash, or null.
 */
export function tableClash(
  existing: Session[],
  adding: (Pick<Session, "startsAt" | "endsAt" | "tables"> & { kind?: SessionKind })[],
  ignore?: string,
): string | null {
  const isLesson = (s: { kind?: SessionKind }) => s.kind === "lesson";
  // A lesson takes the one lesson table, even if it was saved with more before the lesson table existed.
  const uses = (s: { kind?: SessionKind; tables: number }) => (isLesson(s) ? LESSON_TABLES : s.tables);
  const live = existing.filter((s) => s.status === "scheduled" && s.id !== ignore);
  for (const a of adding) {
    const lesson = isLesson(a);
    const capacity = lesson ? LESSON_TABLES : CLUB_TABLES;
    const overlapping = live.filter((s) => isLesson(s) === lesson && s.startsAt < a.endsAt && a.startsAt < s.endsAt);
    // The busiest moment inside the new session is at one of the overlapping sessions' starts, or its own.
    const moments = [a.startsAt, ...overlapping.map((s) => s.startsAt).filter((t) => t > a.startsAt)];
    for (const t of moments) {
      const used = overlapping.filter((s) => s.startsAt <= t && t < s.endsAt).reduce((n, s) => n + uses(s), 0);
      if (used + uses(a) > capacity) {
        const when = `${fmtDay(clubDate(new Date(a.startsAt)), { weekday: "long", month: "long", day: "numeric" })} at ${fmtTime(t)}`;
        if (lesson) return `${when}: the lesson table is already booked for another lesson.`;
        const free = Math.max(0, CLUB_TABLES - used);
        return `${when}: ${used} of the club's ${CLUB_TABLES} tables are already booked, so only ${free} ${free === 1 ? "is" : "are"} free.`;
      }
    }
  }
  return null;
}
