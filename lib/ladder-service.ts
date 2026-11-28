import {
  canLogScores, gamesFromForm, PLAYERS_PER_TABLE, seasonFromForm, seasonOverlap, sessionPoints, type SeasonForm,
} from "./ladder";
import type { LadderStore } from "./ladder-store";

export type Result = { ok: boolean; message: string };

export type TableForScores = {
  id: string;
  sessionId: string | null | undefined;
  status: string;
  startsAt: string;
  playedOn: string;
  players: { user_id: string; name: string }[];
};

/**
 * The form lists the players as seat_0 to seat_3, so the winner and discarder fields refer to the
 * same order the player saw. They must be exactly the people at the table.
 */
function seatsFromForm(get: (name: string) => string | null, table: TableForScores) {
  const ids = Array.from({ length: PLAYERS_PER_TABLE }, (_, i) => get(`seat_${i}`) ?? "");
  const atTable = new Set(table.players.map((p) => p.user_id));
  if (new Set(ids).size !== PLAYERS_PER_TABLE || !ids.every((id) => atTable.has(id))) return null;
  return ids.map((id) => ({ userId: id, name: table.players.find((p) => p.user_id === id)!.name }));
}

/** A player at the table logs its 4 games. Points are worked out here, never taken from the form. */
export async function logScores(
  store: LadderStore, table: TableForScores, userId: string, get: (name: string) => string | null, now: Date,
): Promise<Result> {
  const check = canLogScores({
    table: { sessionId: table.sessionId, status: table.status, startsAt: table.startsAt, playerIds: table.players.map((p) => p.user_id) },
    userId, playedOn: table.playedOn, seasons: await store.seasons(), alreadyLogged: !!(await store.sessionForGame(table.id)), now,
  });
  if (!check.ok) return { ok: false, message: check.reason };
  const players = seatsFromForm(get, table);
  if (!players) return { ok: false, message: "The players at this table changed. Reload the page and try again." };
  const games = gamesFromForm(get);
  if (typeof games === "string") return { ok: false, message: games };
  const saved = await store.addSession(
    { seasonId: check.season.id, gameId: table.id, playedOn: table.playedOn, players, games, points: sessionPoints(games) }, userId,
  );
  if (!saved) return { ok: false, message: "Someone at your table already logged these scores." };
  return { ok: true, message: "Scores saved. The ladder is updated." };
}

/** The admin corrects a logged session. Seats stay as they were; only the games change. */
export async function fixScores(store: LadderStore, sessionId: string, get: (name: string) => string | null, adminId: string): Promise<Result> {
  const s = await store.getSession(sessionId);
  if (!s) return { ok: false, message: "That session was not found." };
  const games = gamesFromForm(get);
  if (typeof games === "string") return { ok: false, message: games };
  await store.updateSession(sessionId, games, sessionPoints(games), adminId);
  return { ok: true, message: "Scores updated." };
}

export async function removeScores(store: LadderStore, sessionId: string): Promise<Result> {
  if (!(await store.getSession(sessionId))) return { ok: false, message: "That session was not found." };
  await store.deleteSession(sessionId);
  return { ok: true, message: "Session removed from the ladder." };
}

export async function createSeason(store: LadderStore, form: SeasonForm, adminId: string): Promise<Result & { id?: string }> {
  const s = seasonFromForm(form);
  if (typeof s === "string") return { ok: false, message: s };
  const clash = seasonOverlap(await store.seasons(), s);
  if (clash) return { ok: false, message: `That overlaps ${clash.name}. Seasons can't overlap, so each table belongs to one.` };
  const id = await store.addSeason({ ...s, status: "active" }, adminId);
  return { ok: true, message: `${s.name} is set up.`, id };
}

/** Changes a season's name, dates or rules. Standings are recalculated from the scores, so nothing is lost. */
export async function editSeason(store: LadderStore, id: string, form: SeasonForm): Promise<Result> {
  const current = await store.getSeason(id);
  if (!current) return { ok: false, message: "That season was not found." };
  const s = seasonFromForm(form);
  if (typeof s === "string") return { ok: false, message: s };
  const clash = seasonOverlap(await store.seasons(), s, id);
  if (clash) return { ok: false, message: `That overlaps ${clash.name}. Seasons can't overlap, so each table belongs to one.` };
  const outside = (await store.sessions(id)).filter((x) => x.playedOn < s.startsOn || x.playedOn > s.endsOn).length;
  if (outside > 0) return { ok: false, message: `${outside} logged session${outside > 1 ? "s fall" : " falls"} outside those dates. Remove ${outside > 1 ? "them" : "it"} first, or keep the dates wider.` };
  await store.updateSeason(id, s);
  return { ok: true, message: "Season updated." };
}

/** Ends a season now: its last day becomes today and no more scores can be logged. */
export async function endSeason(store: LadderStore, id: string, today: string): Promise<Result> {
  const s = await store.getSeason(id);
  if (!s) return { ok: false, message: "That season was not found." };
  if (s.status === "closed") return { ok: false, message: `${s.name} is already closed.` };
  await store.updateSeason(id, { status: "closed", ...(today < s.endsOn && today >= s.startsOn && { endsOn: today }) });
  return { ok: true, message: `${s.name} is closed and its standings are final.` };
}

export async function reopenSeason(store: LadderStore, id: string): Promise<Result> {
  const s = await store.getSeason(id);
  if (!s || s.status !== "closed") return { ok: false, message: "That season isn't closed." };
  await store.updateSeason(id, { status: "active" });
  return { ok: true, message: `${s.name} is open again for scores.` };
}
