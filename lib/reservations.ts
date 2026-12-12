import { hasSeats, type Session } from "./calendar";
import type { Standing } from "./members";

/** Hosts can cancel a table until this long before it starts. (Changing its date/time works until it starts.) */
export const CHANGE_CUTOFF_HOURS = 24;

export function canChangeTable(startsAt: string, now: Date): boolean {
  return new Date(startsAt).getTime() - CHANGE_CUTOFF_HOURS * 3600000 > now.getTime();
}

export type ReserveState =
  | { kind: "reserve"; left: number }
  | { kind: "yours"; gameId: string }
  | { kind: "full" }
  | { kind: "started" }
  | { kind: "sign_in"; left: number }
  | { kind: "members_only"; left: number };

/**
 * What the calendar shows on an open-play session: a Reserve button for members while tables are
 * left, the member's own table if they hold one, or why they can't reserve.
 */
export function reserveState(
  s: Pick<Session, "kind" | "status" | "startsAt" | "tables">,
  reserved: { gameId: string; hostId: string }[],
  viewer: { id: string; standing: Standing; admin?: boolean } | null,
  now: Date,
): ReserveState | null {
  if (!hasSeats(s.kind) || s.status !== "scheduled") return null;
  // Admins can set up several tables in one session, so they keep the Reserve button.
  const mine = viewer && !viewer.admin && reserved.find((r) => r.hostId === viewer.id);
  if (mine) return { kind: "yours", gameId: mine.gameId };
  if (new Date(s.startsAt) <= now) return { kind: "started" };
  const left = Math.max(0, s.tables - reserved.length);
  if (left === 0) return { kind: "full" };
  if (!viewer) return { kind: "sign_in", left };
  const member = viewer.admin || viewer.standing.kind === "active" || viewer.standing.kind === "grace";
  return member ? { kind: "reserve", left } : { kind: "members_only", left };
}

/** The confirm page for reserving a table at a session. Opening it reserves nothing. */
export const reserveHref = (sessionId: string, week?: string) =>
  `/calendar/reserve?session=${encodeURIComponent(sessionId)}${week ? `&week=${encodeURIComponent(week)}` : ""}`;

/** Where Back and Cancel on the confirm page go: the calendar week the member came from. */
export const calendarHref = (week?: string | null) =>
  week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? `/calendar?week=${week}` : "/calendar";

/** The address a host shares so friends can join their table. */
export const inviteUrl = (base: string, token: string) => `${base}/t/${token}`;
