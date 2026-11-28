import { clubDate } from "./calendar";
import { standings, type Boards, type LoggedSession, type Season } from "./ladder";
import { demoLadder, getLadderStore } from "./ladder-store";

export type LadderView = {
  seasons: Season[];
  season: Season | null;
  sessions: LoggedSession[];
  boards: Boards | null;
  today: string;
  /** No database yet: showing a sample season. */
  preview: boolean;
};

/**
 * The season to show: the one asked for, else the one running today, else the most recent one
 * that has started, else the next one coming up.
 */
export function pickSeason(seasons: Season[], today: string, id?: string): Season | null {
  if (id) return seasons.find((s) => s.id === id) ?? null;
  const started = seasons.filter((s) => s.startsOn <= today).sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  const running = started.find((s) => today <= s.endsOn && s.status === "active");
  if (running) return running;
  const upcoming = seasons.filter((s) => s.startsOn > today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  return upcoming[0] ?? started[0] ?? null;
}

export async function getLadderView(seasonId?: string, now = new Date()): Promise<LadderView> {
  const today = clubDate(now);
  const store = getLadderStore();
  if (!store) {
    const { season, sessions } = demoLadder(now);
    return { seasons: [season], season, sessions, boards: standings(season, sessions, today), today, preview: true };
  }
  try {
    const seasons = await store.seasons();
    const season = pickSeason(seasons, today, seasonId);
    const sessions = season ? await store.sessions(season.id) : [];
    return { seasons, season, sessions, boards: season ? standings(season, sessions, today) : null, today, preview: false };
  } catch (e) {
    // Most likely supabase/ladder-seasons.sql hasn't been run yet. Show "no season" rather than an error page.
    console.error("ladder unavailable:", e);
    return { seasons: [], season: null, sessions: [], boards: null, today, preview: false };
  }
}
