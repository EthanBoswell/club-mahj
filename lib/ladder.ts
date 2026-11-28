import { addDays, isDate, weekStart } from "./calendar";

// ---------- Seasons ----------
// A ladder season is a flexible league of 5 to 9 weeks. Players reserve a club table, play a
// session of 4 NMJL games, and log the results. Each player's best sessions each week count
// towards the points board; the average board ranks everyone who has played enough sessions.

export const GAMES_PER_SESSION = 4;
export const PLAYERS_PER_TABLE = 4;
export const MIN_WEEKS = 5;
export const MAX_WEEKS = 9;

export type Season = {
  id: string;
  name: string;
  /** Club dates, "YYYY-MM-DD", both included. */
  startsOn: string;
  endsOn: string;
  /** How many sessions a week count towards the points board. */
  bestPerWeek: number;
  /** Sessions a player needs before they appear on the average board. */
  minForAverage: number;
  /** A closed season is final: no more scores, and its boards are history. */
  status: "active" | "closed";
};

export type SeasonPhase = "upcoming" | "live" | "finished" | "closed";

export function seasonPhase(s: Season, today: string): SeasonPhase {
  if (s.status === "closed") return "closed";
  if (today < s.startsOn) return "upcoming";
  if (today > s.endsOn) return "finished";
  return "live";
}

/** Whole weeks the season runs, counting a part week as one. */
export function seasonWeeks(s: Pick<Season, "startsOn" | "endsOn">): number {
  const days = (Date.parse(`${s.endsOn}T00:00:00Z`) - Date.parse(`${s.startsOn}T00:00:00Z`)) / 86400000 + 1;
  return Math.ceil(days / 7);
}

/** Which week of the season a date falls in, from 1. Weeks start on Sunday, like the calendar. */
export function weekNumber(s: Pick<Season, "startsOn">, ymd: string): number {
  const first = weekStart(s.startsOn);
  return Math.floor((Date.parse(`${weekStart(ymd)}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86400000)) + 1;
}

export type SeasonForm = { name: string; startsOn: string; weeks: string; bestPerWeek: string; minForAverage: string };

/** Checks the admin's season form. A season starts on a Sunday and runs whole weeks. */
export function seasonFromForm(f: SeasonForm): Omit<Season, "id" | "status"> | string {
  const name = f.name.trim();
  if (!name) return "Give the season a name, like \"Winter 2027\".";
  if (name.length > 60) return "Keep the season name under 60 characters.";
  if (!isDate(f.startsOn)) return "Pick the date the season starts.";
  const weeks = Number(f.weeks);
  if (!Number.isInteger(weeks) || weeks < MIN_WEEKS || weeks > MAX_WEEKS) return `A season runs ${MIN_WEEKS} to ${MAX_WEEKS} weeks.`;
  const bestPerWeek = Number(f.bestPerWeek);
  if (!Number.isInteger(bestPerWeek) || bestPerWeek < 1 || bestPerWeek > 7) return "Count 1 to 7 sessions a week.";
  const minForAverage = Number(f.minForAverage);
  if (!Number.isInteger(minForAverage) || minForAverage < 1 || minForAverage > 50) return "The average board needs a minimum of 1 to 50 sessions.";
  const startsOn = weekStart(f.startsOn);
  return { name, startsOn, endsOn: addDays(startsOn, weeks * 7 - 1), bestPerWeek, minForAverage };
}

/** Seasons may not overlap, so every table belongs to at most one. */
export function seasonOverlap(existing: Season[], next: Pick<Season, "startsOn" | "endsOn">, ignoreId?: string): Season | null {
  return existing.find((s) => s.id !== ignoreId && s.startsOn <= next.endsOn && next.startsOn <= s.endsOn) ?? null;
}

export const seasonFor = (seasons: Season[], ymd: string) => seasons.find((s) => s.startsOn <= ymd && ymd <= s.endsOn) ?? null;

// ---------- Scoring one game ----------
// NMJL payouts: when a hand is won off a discard, the player who threw it pays double the hand's
// value and the other two pay its value. A self-drawn hand (picked from the wall) is paid double by
// all three. A jokerless hand doubles every payment. A wall game, where nobody makes a hand, pays
// nothing. Points always add up to zero across the table.

export type GameResult =
  | { wall: true }
  | {
      wall?: false;
      /** Index of the winner among the session's 4 players. */
      winner: number;
      /** The hand's value on the card, e.g. 25. */
      value: number;
      /** Index of the player who threw the winning tile, or "self" when the winner drew it. */
      from: number | "self";
      jokerless: boolean;
    };

export const MIN_HAND = 20;
export const MAX_HAND = 150;

export function gamePoints(g: GameResult): number[] {
  const pts = Array<number>(PLAYERS_PER_TABLE).fill(0);
  if (g.wall) return pts;
  const mult = g.jokerless ? 2 : 1;
  for (let p = 0; p < PLAYERS_PER_TABLE; p++) {
    if (p === g.winner) continue;
    const pay = g.value * mult * (g.from === "self" || g.from === p ? 2 : 1);
    pts[p] -= pay;
    pts[g.winner] += pay;
  }
  return pts;
}

/** Each player's points for a whole session of games. */
export function sessionPoints(games: GameResult[]): number[] {
  return games.reduce((sum, g) => gamePoints(g).map((v, i) => sum[i] + v), Array<number>(PLAYERS_PER_TABLE).fill(0));
}

/**
 * Reads the 4 games from the score form. Fields per game n (1 to 4): winner_n ("wall" or a seat
 * 0 to 3), from_n ("self" or a seat), value_n, jokerless_n.
 */
export function gamesFromForm(get: (name: string) => string | null): GameResult[] | string {
  const games: GameResult[] = [];
  for (let n = 1; n <= GAMES_PER_SESSION; n++) {
    const winner = get(`winner_${n}`) ?? "";
    if (winner === "wall") { games.push({ wall: true }); continue; }
    const w = seat(winner);
    if (w === null) return `Game ${n}: pick who won, or mark it a wall game.`;
    const value = Number(get(`value_${n}`) ?? "");
    if (!Number.isInteger(value) || value < MIN_HAND || value > MAX_HAND || value % 5 !== 0)
      return `Game ${n}: enter the hand's value from the card (${MIN_HAND} to ${MAX_HAND}, in fives).`;
    const fromRaw = get(`from_${n}`) ?? "";
    const from = fromRaw === "self" ? "self" : seat(fromRaw);
    if (from === null) return `Game ${n}: pick who threw the winning tile, or "Self-drawn".`;
    if (from === w) return `Game ${n}: the winner can't have thrown their own winning tile. Choose "Self-drawn" instead.`;
    games.push({ winner: w, value, from, jokerless: get(`jokerless_${n}`) === "on" });
  }
  return games;
}

function seat(v: string): number | null {
  const n = Number(v);
  return v !== "" && Number.isInteger(n) && n >= 0 && n < PLAYERS_PER_TABLE ? n : null;
}

/** "Game 2: Kiara, 35 off Dana" style lines for a session's results. */
export function describeGame(g: GameResult, names: string[]): string {
  if (g.wall) return "Wall game";
  const how = g.from === "self" ? "self-drawn" : `off ${names[g.from]}`;
  return `${names[g.winner]} won a ${g.value}${g.jokerless ? " jokerless" : ""}, ${how}`;
}

// ---------- Standings ----------

export type LoggedSession = {
  id: string;
  gameId: string;
  /** The club date the table was played on. */
  playedOn: string;
  players: { userId: string; name: string }[];
  games: GameResult[];
  /** Points per player, in the same order as players. Kept with the session so the boards are quick to read. */
  points: number[];
};

export type Standing = {
  userId: string;
  name: string;
  rank: number;
  /** The points board: each week's best sessions, added up. */
  total: number;
  sessions: number;
  /** Average points across every session played. */
  average: number;
  /** Places moved since the start of this week: positive is up. Null for someone new this week. */
  moved: number | null;
};

type Tally = { userId: string; name: string; weeks: Map<number, number[]>; all: number[] };

function tally(season: Season, sessions: LoggedSession[]): Tally[] {
  const byUser = new Map<string, Tally>();
  for (const s of sessions) {
    const week = weekNumber(season, s.playedOn);
    s.players.forEach((p, i) => {
      const t: Tally = byUser.get(p.userId) ?? { userId: p.userId, name: p.name, weeks: new Map(), all: [] };
      t.name = p.name;
      t.all.push(s.points[i]);
      t.weeks.set(week, [...(t.weeks.get(week) ?? []), s.points[i]]);
      byUser.set(p.userId, t);
    });
  }
  return [...byUser.values()];
}

const bestOf = (scores: number[], n: number) => [...scores].sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Gives equal places to rows that tie on every key, like 1, 2, 2, 4. */
function ranked<T>(rows: T[], keys: ((r: T) => number)[]): (T & { rank: number })[] {
  const same = (a: T, b: T) => keys.every((k) => k(a) === k(b));
  return rows.map((r, i) => {
    let first = i;
    while (first > 0 && same(rows[first - 1], r)) first--;
    return { ...r, rank: first + 1 };
  });
}

function pointsBoard(season: Season, sessions: LoggedSession[]): Omit<Standing, "moved">[] {
  const rows = tally(season, sessions).map((t) => ({
    userId: t.userId,
    name: t.name,
    total: [...t.weeks.values()].reduce((sum, w) => sum + bestOf(w, season.bestPerWeek), 0),
    sessions: t.all.length,
    average: round1(t.all.reduce((a, b) => a + b, 0) / t.all.length),
  }));
  rows.sort((a, b) => b.total - a.total || b.average - a.average || a.name.localeCompare(b.name));
  return ranked(rows, [(r) => r.total, (r) => r.average]);
}

function averageBoard(season: Season, sessions: LoggedSession[]): Omit<Standing, "moved">[] {
  const rows = pointsBoard(season, sessions).filter((r) => r.sessions >= season.minForAverage);
  rows.sort((a, b) => b.average - a.average || b.sessions - a.sessions || a.name.localeCompare(b.name));
  return ranked(rows, [(r) => r.average, (r) => r.sessions]);
}

function withMovement(now: Omit<Standing, "moved">[], before: Omit<Standing, "moved">[]): Standing[] {
  const was = new Map(before.map((r) => [r.userId, r.rank]));
  return now.map((r) => {
    const prev = was.get(r.userId);
    return { ...r, moved: prev === undefined ? null : prev - r.rank };
  });
}

export type Boards = {
  points: Standing[];
  average: Standing[];
  /** The week of the season "today" falls in, clamped to the season. */
  week: number;
  weeks: number;
};

/**
 * Both leaderboards, with how far each player has moved since the start of the current week.
 * Sessions are compared by the date they were played, so a score logged late still moves people
 * for the week it belongs to.
 */
export function standings(season: Season, sessions: LoggedSession[], today: string): Boards {
  const weeks = seasonWeeks(season);
  const week = Math.min(Math.max(weekNumber(season, today), 1), weeks);
  const inSeason = sessions.filter((s) => s.playedOn >= season.startsOn && s.playedOn <= season.endsOn);
  // Movement compares with the board as it stood when this week began. Once the season is over,
  // it compares with the start of the last week.
  const cutoff = addDays(weekStart(season.startsOn), (week - 1) * 7);
  const before = inSeason.filter((s) => s.playedOn < cutoff);
  return {
    points: withMovement(pointsBoard(season, inSeason), week > 1 ? pointsBoard(season, before) : []),
    average: withMovement(averageBoard(season, inSeason), week > 1 ? averageBoard(season, before) : []),
    week,
    weeks,
  };
}

/** One player's sessions this season and how each week counted, for "my season". */
export function playerWeeks(season: Season, sessions: LoggedSession[], userId: string) {
  const mine = sessions
    .map((s) => ({ s, i: s.players.findIndex((p) => p.userId === userId) }))
    .filter(({ i }) => i >= 0);
  const weeks = new Map<number, { playedOn: string; points: number; counted: boolean; gameId: string }[]>();
  for (const { s, i } of mine) {
    const w = weekNumber(season, s.playedOn);
    weeks.set(w, [...(weeks.get(w) ?? []), { playedOn: s.playedOn, points: s.points[i], counted: false, gameId: s.gameId }]);
  }
  for (const list of weeks.values()) {
    [...list].sort((a, b) => b.points - a.points).slice(0, season.bestPerWeek).forEach((e) => (e.counted = true));
    list.sort((a, b) => a.playedOn.localeCompare(b.playedOn));
  }
  return [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([week, list]) => ({ week, sessions: list }));
}

// ---------- Who may log a table ----------

export type ScoreCheck = { ok: true; season: Season } | { ok: false; reason: string };

/**
 * A table counts for the ladder when it was reserved on the club calendar, has exactly 4 players,
 * has started, falls inside a season that is still open, and hasn't been logged yet. Any player at
 * the table may log it; the admin can fix it afterwards.
 */
export function canLogScores(input: {
  table: { sessionId: string | null | undefined; status: string; startsAt: string; playerIds: string[] };
  userId: string;
  playedOn: string;
  seasons: Season[];
  alreadyLogged: boolean;
  now: Date;
}): ScoreCheck {
  const { table, userId, playedOn, seasons, alreadyLogged, now } = input;
  const season = seasonFor(seasons, playedOn);
  if (!season) return { ok: false, reason: "This table isn't in a ladder season." };
  if (season.status === "closed") return { ok: false, reason: `${season.name} is closed, so its scores are final.` };
  if (!table.sessionId) return { ok: false, reason: "Only tables reserved on the club calendar count for the ladder." };
  if (table.status !== "open") return { ok: false, reason: "This table was cancelled." };
  if (!table.playerIds.includes(userId)) return { ok: false, reason: "Only the players at this table can log its scores." };
  if (table.playerIds.length !== PLAYERS_PER_TABLE) return { ok: false, reason: `A ladder session needs ${PLAYERS_PER_TABLE} players at the table.` };
  if (new Date(table.startsAt) > now) return { ok: false, reason: "You can log scores once the table has started." };
  if (alreadyLogged) return { ok: false, reason: "Scores for this table are already in. Ask the club if something needs fixing." };
  return { ok: true, season };
}
