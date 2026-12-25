import type { Session } from "./calendar";

/** Only upcoming, bookable-time lessons belong on the lesson schedule. */
export function upcomingLessons(sessions: Session[], now: Date, end: Date) {
  return sessions.filter(s => s.kind === "lesson" && s.status === "scheduled" &&
    new Date(s.startsAt) >= now && new Date(s.startsAt) < end)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}
