import { cache } from "react";
import { createClient } from "./supabase/server";
import { isConfigured } from "./supabase/config";
import type { SeatChange } from "./seats";
import type { TableRequest } from "./table-requests";
import type { Challenge, Game, LadderRow, Profile } from "./types";

const day = 86400000;
const inDays = (d: number, h = 18) => {
  const t = new Date(Date.now() + d * day);
  t.setHours(h, 0, 0, 0);
  return t.toISOString();
};

const DEMO_GAMES: Game[] = [
  { id: "demo-1", host_id: "d1", title: "Sunday Social: American Mahj", style: "american", skill: "any", starts_at: inDays(3, 14), location_name: "Common Market, Plaza Midwood", city: "Charlotte", seats: 4, notes: "Cards provided. Bring a snack to share!", status: "open", host: { display_name: "Renee" }, players: [{ user_id: "d1", name: "Renee" }, { user_id: "d2", name: "Tasha" }] },
  { id: "demo-2", host_id: "d3", title: "Beginners Welcome Table", style: "american", skill: "beginner", starts_at: inDays(5, 18), location_name: "Private home, South End", city: "Charlotte", seats: 4, notes: "Learning night. Patient players only.", status: "open", host: { display_name: "Monique" }, players: [{ user_id: "d3", name: "Monique" }] },
  { id: "demo-3", host_id: "d4", title: "Riichi Practice Night", style: "riichi", skill: "intermediate", starts_at: inDays(7, 19), location_name: "Tryon Tea House", city: "Charlotte", seats: 4, notes: null, status: "open", host: { display_name: "Kiara" }, players: [{ user_id: "d4", name: "Kiara" }, { user_id: "d5", name: "Dana" }, { user_id: "d6", name: "Jo" }, { user_id: "d7", name: "Simone" }] },
];

const DEMO_LADDER: LadderRow[] = [
  { user_id: "d4", name: "Kiara W.", rank: 1, wins: 14, losses: 3 },
  { user_id: "d1", name: "Renee T.", rank: 2, wins: 11, losses: 5 },
  { user_id: "d6", name: "Jo M.", rank: 3, wins: 9, losses: 6 },
  { user_id: "d2", name: "Tasha B.", rank: 4, wins: 7, losses: 7 },
  { user_id: "d3", name: "Monique R.", rank: 5, wins: 4, losses: 6 },
  { user_id: "d5", name: "Dana P.", rank: 6, wins: 2, losses: 5 },
  { user_id: "d7", name: "Simone L.", rank: 7, wins: 1, losses: 4 },
];

/**
 * The signed-in person and their profile. Wrapped in React's cache so the menu and the page share one
 * lookup per request instead of each asking Supabase Auth again.
 */
export const getUser = cache(async function getUser() {
  if (!isConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", data.user.id).single();
  return { id: data.user.id, email: data.user.email ?? "", profile: profile as Profile | null };
});

type GameRow = Omit<Game, "players" | "host"> & {
  host: { display_name: string } | { display_name: string }[] | null;
  game_players: { user_id: string; profiles: { display_name: string } | { display_name: string }[] | null }[];
};
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] ?? null : v);

function toGame(g: GameRow): Game {
  return {
    ...g,
    host: one(g.host ?? null),
    players: (g.game_players ?? []).map((p) => ({ user_id: p.user_id, name: one(p.profiles ?? null)?.display_name ?? "Member" })),
  };
}

// Named columns, not "*": the invite token is hidden from the browser key (see supabase/reservations.sql).
const GAME_COLUMNS = "id, host_id, title, style, skill, starts_at, location_name, city, seats, notes, status, session_id";
// game_players points at profiles twice (user_id, and added_by from seat-management.sql), so the seat's
// name must say which link to follow (!user_id). Without it Supabase refuses the whole query as
// ambiguous, and every table page shows "not found".
export const GAME_SELECT = `${GAME_COLUMNS}, host:profiles!games_host_id_fkey(display_name), game_players(user_id, profiles!user_id(display_name))`;
// Fallback with no names at all, so a schema surprise shows a table with "Member" seats instead of a 404.
const GAME_SELECT_PLAIN = `${GAME_COLUMNS}, game_players(user_id)`;

export async function getGames(): Promise<Game[]> {
  if (!isConfigured) return DEMO_GAMES;
  const supabase = await createClient();
  const since = new Date(Date.now() - 3 * 3600000).toISOString();
  const query = (cols: string) => supabase.from("games").select(cols).eq("status", "open").gte("starts_at", since).order("starts_at");
  let { data, error } = await query(GAME_SELECT);
  if (error) {
    console.error("getGames: falling back to a plain select:", error.message);
    ({ data, error } = await query(GAME_SELECT_PLAIN));
  }
  return ((data ?? []) as unknown as GameRow[]).map(toGame);
}

export async function getGame(id: string): Promise<Game | null> {
  if (!isConfigured) return DEMO_GAMES.find((g) => g.id === id) ?? null;
  const supabase = await createClient();
  let { data, error } = await supabase.from("games").select(GAME_SELECT).eq("id", id).maybeSingle();
  if (error) {
    // Not "no such table": the query itself failed. Log it and try without names rather than 404.
    console.error("getGame: falling back to a plain select:", error.message);
    ({ data, error } = await supabase.from("games").select(GAME_SELECT_PLAIN).eq("id", id).maybeSingle());
    if (error) console.error("getGame failed:", error.message);
  }
  return data ? toGame(data as unknown as GameRow) : null;
}

export async function getLadder(): Promise<LadderRow[]> {
  if (!isConfigured) return DEMO_LADDER;
  const supabase = await createClient();
  const { data } = await supabase
    .from("ladder_entries")
    .select("user_id, rank, wins, losses, profiles(display_name)")
    .order("rank");
  return (data ?? []).map((r: any) => ({
    user_id: r.user_id,
    rank: r.rank,
    wins: r.wins,
    losses: r.losses,
    name: one(r.profiles)?.display_name ?? "Member",
  }));
}

export async function getChallenges(): Promise<Challenge[]> {
  if (!isConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("ladder_challenges")
    .select("*, a:profiles!ladder_challenges_challenger_id_fkey(display_name), b:profiles!ladder_challenges_challenged_id_fkey(display_name)")
    .order("created_at", { ascending: false })
    .limit(40);
  return (data ?? []).map((c: any) => ({
    ...c,
    challenger_name: one(c.a)?.display_name ?? "Member",
    challenged_name: one(c.b)?.display_name ?? "Member",
  }));
}

export type ReservedTable = { gameId: string; hostId: string; hostName: string; title: string; players: number; seats: number };

/** Open tables reserved in each of these calendar sessions, with who reserved them. */
export async function getReservations(sessionIds: string[]): Promise<Map<string, ReservedTable[]>> {
  const map = new Map<string, ReservedTable[]>(sessionIds.map((id) => [id, []]));
  if (!isConfigured || sessionIds.length === 0) return map;
  const supabase = await createClient();
  const { data } = await supabase
    .from("games")
    .select("id, host_id, session_id, title, seats, created_at, host:profiles!games_host_id_fkey(display_name), game_players(user_id)")
    .in("session_id", sessionIds)
    .eq("status", "open")
    .order("created_at");
  type Row = { id: string; host_id: string; session_id: string; title: string; seats: number; host: { display_name: string } | { display_name: string }[] | null; game_players: { user_id: string }[] | null };
  for (const g of (data ?? []) as unknown as Row[]) {
    map.get(g.session_id)?.push({
      gameId: g.id, hostId: g.host_id, hostName: one(g.host)?.display_name ?? "A member", title: g.title,
      players: g.game_players?.length ?? 0, seats: g.seats,
    });
  }
  return map;
}

/** Seats taken at a table, counting seats held for people who still owe the drop-in fee. */
export async function getSeatsTaken(game: Game): Promise<number> {
  if (!isConfigured) return game.players.length;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("seats_taken", { g: game.id });
  return error || typeof data !== "number" ? game.players.length : Math.max(data, game.players.length);
}

/**
 * Requests to join a table that the viewer may see: the host sees all of them, anyone else only
 * their own (row-level security decides).
 */
export async function getTableRequests(gameId: string): Promise<TableRequest[]> {
  if (!isConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("table_requests")
    .select("id, game_id, user_id, note, status, fee_cents, created_at, profiles(display_name)")
    .eq("game_id", gameId)
    .order("created_at");
  // Before supabase/table-requests.sql has been run the table is missing: no requests.
  if (error) return [];
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id, gameId: r.game_id, userId: r.user_id, name: one(r.profiles as { display_name: string } | null)?.display_name ?? "Someone",
    note: r.note, status: r.status, feeCents: r.fee_cents, createdAt: r.created_at,
  }));
}

/** The host's invite token for their table (null for anyone else). */
export async function getInviteToken(gameId: string): Promise<string | null> {
  if (!isConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("table_invite", { g: gameId });
  return (data as string | null) ?? null;
}

/** The table an invite link points to. */
export async function getGameForInvite(token: string): Promise<Game | null> {
  if (!isConfigured || !/^[0-9a-f]{16,64}$/.test(token)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("table_for_invite", { token });
  return data ? getGame(data as string) : null;
}

// ---------- Seats (supabase/seat-management.sql) ----------
// Each of these returns nothing when that SQL hasn't been run yet, so the pages keep working.

export type SeatDetail = { userId: string; paidCents: number | null; addedBy: string | null; addReason: string | null };

/** What was paid for each seat and why a host added them: the host and admins see all, anyone else their own. */
export async function getSeatDetails(gameId: string): Promise<Map<string, SeatDetail>> {
  const map = new Map<string, SeatDetail>();
  if (!isConfigured) return map;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("table_seat_details", { g: gameId });
  if (error || !Array.isArray(data)) return map;
  for (const r of data as { user_id: string; paid_cents: number | null; added_by: string | null; add_reason: string | null }[]) {
    map.set(r.user_id, { userId: r.user_id, paidCents: r.paid_cents, addedBy: r.added_by, addReason: r.add_reason });
  }
  return map;
}

/** The table's seat history: the host and admins see all of it, anyone else only their own. */
export async function getSeatChanges(gameId: string): Promise<SeatChange[]> {
  if (!isConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seat_changes")
    .select("id, user_id, action, reason, note, created_at, who:profiles!seat_changes_user_id_fkey(display_name), by:profiles!seat_changes_by_user_fkey(display_name)")
    .eq("game_id", gameId)
    .order("created_at");
  if (error) return [];
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id, userId: r.user_id, name: one(r.who as { display_name: string } | null)?.display_name ?? "Someone",
    action: r.action, reason: r.reason, note: r.note, byName: one(r.by as { display_name: string } | null)?.display_name ?? null,
    createdAt: r.created_at,
  }));
}

/** Everyone a host can seat: every account the club hasn't turned down, by name. */
export async function getPeople(): Promise<{ id: string; name: string }[]> {
  if (!isConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, member_status")
    .neq("member_status", "rejected")
    .order("display_name")
    .limit(2000);
  if (error) return [];
  return ((data ?? []) as { id: string; display_name: string }[]).map((p) => ({ id: p.id, name: p.display_name }));
}

/** The viewer's unused seat credits, oldest first. */
export async function getMyCredits(userId: string): Promise<{ id: string; amountCents: number; createdAt: string }[]> {
  if (!isConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seat_credits")
    .select("id, amount_cents, created_at")
    .eq("user_id", userId)
    .is("used_at", null)
    .order("created_at");
  if (error) return [];
  return ((data ?? []) as { id: string; amount_cents: number; created_at: string }[]).map((c) => ({ id: c.id, amountCents: c.amount_cents, createdAt: c.created_at }));
}
