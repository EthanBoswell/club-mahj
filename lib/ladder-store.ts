import { createClient } from "@supabase/supabase-js";
import { addDays, clubDate, weekStart } from "./calendar";
import { sessionPoints, type GameResult, type LoggedSession, type Season } from "./ladder";

export type NewLoggedSession = Omit<LoggedSession, "id"> & { seasonId: string };

export interface LadderStore {
  seasons(): Promise<Season[]>;
  getSeason(id: string): Promise<Season | null>;
  addSeason(s: Omit<Season, "id">, adminId: string): Promise<string>;
  updateSeason(id: string, fields: Partial<Omit<Season, "id">>): Promise<void>;
  sessions(seasonId: string): Promise<(LoggedSession & { seasonId: string })[]>;
  getSession(id: string): Promise<(LoggedSession & { seasonId: string }) | null>;
  sessionForGame(gameId: string): Promise<(LoggedSession & { seasonId: string }) | null>;
  /** Saves a new session. Returns false if the table was logged by someone else first. */
  addSession(s: NewLoggedSession, userId: string): Promise<boolean>;
  updateSession(id: string, games: GameResult[], points: number[], editorId: string): Promise<void>;
  deleteSession(id: string): Promise<void>;
}

type SeasonRow = {
  id: string; name: string; starts_on: string; ends_on: string; best_per_week: number; min_for_average: number; status: Season["status"];
};
type ScoreRow = { user_id: string; seat: number; points: number; profiles: { display_name: string } | { display_name: string }[] | null };
type SessionRow = { id: string; season_id: string; game_id: string; played_on: string; games: GameResult[]; ladder_scores: ScoreRow[] };

const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] ?? null : v);
const toSeason = (r: SeasonRow): Season => ({
  id: r.id, name: r.name, startsOn: r.starts_on, endsOn: r.ends_on, bestPerWeek: r.best_per_week, minForAverage: r.min_for_average, status: r.status,
});
const seasonRow = (s: Partial<Omit<Season, "id">>) => ({
  ...(s.name !== undefined && { name: s.name }),
  ...(s.startsOn !== undefined && { starts_on: s.startsOn }),
  ...(s.endsOn !== undefined && { ends_on: s.endsOn }),
  ...(s.bestPerWeek !== undefined && { best_per_week: s.bestPerWeek }),
  ...(s.minForAverage !== undefined && { min_for_average: s.minForAverage }),
  ...(s.status !== undefined && { status: s.status }),
});
function toSession(r: SessionRow): LoggedSession & { seasonId: string } {
  const seats = [...(r.ladder_scores ?? [])].sort((a, b) => a.seat - b.seat);
  return {
    id: r.id, seasonId: r.season_id, gameId: r.game_id, playedOn: r.played_on, games: r.games,
    players: seats.map((s) => ({ userId: s.user_id, name: one(s.profiles)?.display_name ?? "Member" })),
    points: seats.map((s) => s.points),
  };
}
const SESSION_SELECT = "id, season_id, game_id, played_on, games, ladder_scores(user_id, seat, points, profiles(display_name))";

// Service-role client. The boards are public; every write goes through lib/ladder-service.ts,
// which checks who may log or fix a table first.
export function getLadderStore(): LadderStore | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { persistSession: false } });

  const scoreRows = (sessionId: string, players: { userId: string }[], points: number[]) =>
    players.map((p, seat) => ({ session_id: sessionId, user_id: p.userId, seat, points: points[seat] }));

  return {
    async seasons() {
      const { data, error } = await db.from("ladder_seasons").select().order("starts_on", { ascending: false });
      if (error) throw new Error(`season lookup failed: ${error.message}`);
      return ((data ?? []) as SeasonRow[]).map(toSeason);
    },
    async getSeason(id) {
      const { data, error } = await db.from("ladder_seasons").select().eq("id", id).maybeSingle();
      if (error) throw new Error(`season lookup failed: ${error.message}`);
      return data ? toSeason(data as SeasonRow) : null;
    },
    async addSeason(s, adminId) {
      const { data, error } = await db.from("ladder_seasons").insert({ ...seasonRow(s), created_by: adminId }).select("id").single();
      if (error) throw new Error(`season save failed: ${error.message}`);
      return (data as { id: string }).id;
    },
    async updateSeason(id, fields) {
      const { error } = await db.from("ladder_seasons").update(seasonRow(fields)).eq("id", id);
      if (error) throw new Error(`season update failed: ${error.message}`);
    },
    async sessions(seasonId) {
      const { data, error } = await db.from("ladder_sessions").select(SESSION_SELECT).eq("season_id", seasonId).order("played_on");
      if (error) throw new Error(`ladder lookup failed: ${error.message}`);
      return ((data ?? []) as unknown as SessionRow[]).map(toSession);
    },
    async getSession(id) {
      const { data, error } = await db.from("ladder_sessions").select(SESSION_SELECT).eq("id", id).maybeSingle();
      if (error) throw new Error(`ladder lookup failed: ${error.message}`);
      return data ? toSession(data as unknown as SessionRow) : null;
    },
    async sessionForGame(gameId) {
      const { data, error } = await db.from("ladder_sessions").select(SESSION_SELECT).eq("game_id", gameId).maybeSingle();
      if (error) throw new Error(`ladder lookup failed: ${error.message}`);
      return data ? toSession(data as unknown as SessionRow) : null;
    },
    async addSession(s, userId) {
      const { data, error } = await db.from("ladder_sessions")
        .insert({ season_id: s.seasonId, game_id: s.gameId, played_on: s.playedOn, games: s.games, entered_by: userId })
        .select("id").single();
      if (error?.code === "23505") return false; // someone else at the table logged it first
      if (error) throw new Error(`score save failed: ${error.message}`);
      const id = (data as { id: string }).id;
      const { error: e2 } = await db.from("ladder_scores").insert(scoreRows(id, s.players, s.points));
      if (e2) {
        await db.from("ladder_sessions").delete().eq("id", id);
        throw new Error(`score save failed: ${e2.message}`);
      }
      return true;
    },
    async updateSession(id, games, points, editorId) {
      const { error } = await db.from("ladder_sessions").update({ games, edited_by: editorId, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(`score update failed: ${error.message}`);
      for (const [seat, p] of points.entries()) {
        const { error: e2 } = await db.from("ladder_scores").update({ points: p }).eq("session_id", id).eq("seat", seat);
        if (e2) throw new Error(`score update failed: ${e2.message}`);
      }
    },
    async deleteSession(id) {
      const { error } = await db.from("ladder_sessions").delete().eq("id", id);
      if (error) throw new Error(`score delete failed: ${error.message}`);
    },
  };
}

// ---------- Preview mode ----------

const DEMO_PLAYERS = ["Kiara W.", "Renee T.", "Jo M.", "Tasha B.", "Monique R.", "Dana P.", "Simone L.", "Ava C."]
  .map((name, i) => ({ userId: `d${i + 1}`, name }));

/** A season two and a half weeks in, so the boards and arrows can be shown before Supabase is connected. */
export function demoLadder(now: Date): { season: Season; sessions: LoggedSession[] } {
  const today = clubDate(now);
  const startsOn = addDays(weekStart(today), -14);
  const season: Season = { id: "demo-season", name: "Winter Season", startsOn, endsOn: addDays(startsOn, 8 * 7 - 1), bestPerWeek: 2, minForAverage: 3, status: "active" };
  // Winners and discarders below are DEMO_PLAYERS numbers; toSeats turns them into seats at the table.
  const tables: [number, number[], GameResult[]][] = [
    [1, [0, 1, 2, 3], [{ winner: 0, value: 25, from: 1, jokerless: false }, { winner: 2, value: 30, from: "self", jokerless: false }, { wall: true }, { winner: 0, value: 35, from: 3, jokerless: false }]],
    [3, [4, 5, 6, 7], [{ winner: 4, value: 25, from: 5, jokerless: false }, { winner: 7, value: 25, from: 6, jokerless: false }, { winner: 4, value: 30, from: 7, jokerless: false }, { wall: true }]],
    [5, [0, 4, 1, 5], [{ winner: 1, value: 25, from: 0, jokerless: false }, { winner: 1, value: 40, from: "self", jokerless: false }, { winner: 4, value: 25, from: 5, jokerless: false }, { winner: 0, value: 30, from: 5, jokerless: false }]],
    [8, [2, 3, 6, 7], [{ winner: 3, value: 25, from: 2, jokerless: true }, { winner: 6, value: 30, from: 7, jokerless: false }, { winner: 3, value: 35, from: "self", jokerless: false }, { wall: true }]],
    [10, [1, 2, 5, 6], [{ winner: 5, value: 50, from: "self", jokerless: false }, { winner: 2, value: 25, from: 1, jokerless: false }, { winner: 5, value: 25, from: 6, jokerless: false }, { winner: 1, value: 30, from: 6, jokerless: false }]],
    [12, [0, 3, 4, 7], [{ winner: 7, value: 30, from: 0, jokerless: false }, { winner: 3, value: 25, from: "self", jokerless: false }, { winner: 7, value: 25, from: 4, jokerless: false }, { winner: 0, value: 25, from: 4, jokerless: false }]],
    [14, [0, 1, 6, 7], [{ winner: 6, value: 35, from: 0, jokerless: false }, { winner: 6, value: 25, from: "self", jokerless: false }, { winner: 1, value: 25, from: 7, jokerless: false }, { wall: true }]],
    [15, [2, 3, 4, 5], [{ winner: 2, value: 30, from: "self", jokerless: false }, { winner: 2, value: 25, from: 5, jokerless: false }, { winner: 4, value: 25, from: 3, jokerless: false }, { winner: 3, value: 25, from: 5, jokerless: false }]],
  ];
  const sessions = tables
    .filter(([day]) => addDays(startsOn, day) <= today)
    .map(([day, seats, played], i) => {
      const games = played.map((g): GameResult => g.wall ? g : { ...g, winner: seats.indexOf(g.winner), from: g.from === "self" ? "self" : seats.indexOf(g.from) });
      return {
        id: `demo-ls${i}`, gameId: `demo-g${i}`, playedOn: addDays(startsOn, day),
        players: seats.map((s) => DEMO_PLAYERS[s]), games, points: sessionPoints(games),
      };
    });
  return { season, sessions };
}
