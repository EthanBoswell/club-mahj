import { describe, expect, it } from "vitest";
import type { GameResult, LoggedSession, Season } from "@/lib/ladder";
import type { LadderStore } from "@/lib/ladder-store";
import { createSeason, editSeason, endSeason, fixScores, logScores, removeScores, reopenSeason, type TableForScores } from "@/lib/ladder-service";

type Row = LoggedSession & { seasonId: string };

function fakeLadder(seasons: Season[] = [], sessions: Row[] = []) {
  let n = 0;
  const store: LadderStore & { seasonRows: Season[]; rows: Row[] } = {
    seasonRows: seasons.map((s) => ({ ...s })),
    rows: sessions.map((s) => ({ ...s })),
    async seasons() { return store.seasonRows; },
    async getSeason(id) { return store.seasonRows.find((s) => s.id === id) ?? null; },
    async addSeason(s) { const id = `season-${++n}`; store.seasonRows.push({ ...s, id }); return id; },
    async updateSeason(id, f) { Object.assign(store.seasonRows.find((s) => s.id === id)!, f); },
    async sessions(id) { return store.rows.filter((r) => r.seasonId === id); },
    async getSession(id) { return store.rows.find((r) => r.id === id) ?? null; },
    async sessionForGame(g) { return store.rows.find((r) => r.gameId === g) ?? null; },
    async addSession(s) {
      if (store.rows.some((r) => r.gameId === s.gameId)) return false;
      store.rows.push({ ...s, id: `ls-${++n}` });
      return true;
    },
    async updateSession(id, games, points) { Object.assign(store.rows.find((r) => r.id === id)!, { games, points }); },
    async deleteSession(id) { store.rows = store.rows.filter((r) => r.id !== id); },
  };
  return store;
}

const season: Season = { id: "s1", name: "Winter", startsOn: "2026-11-29", endsOn: "2027-01-23", bestPerWeek: 2, minForAverage: 3, status: "active" };
const table: TableForScores = {
  id: "g1", sessionId: "cal1", status: "open", startsAt: "2026-12-01T23:00:00Z", playedOn: "2026-12-01",
  players: ["Ann", "Bea", "Cat", "Dot"].map((name, i) => ({ user_id: `u${i}`, name })),
};
const now = new Date("2026-12-02T03:00:00Z");
const form = (f: Record<string, string>) => (k: string) => f[k] ?? null;
// Seats listed in a different order from the table, as the page might show them.
const fields = {
  seat_0: "u2", seat_1: "u0", seat_2: "u1", seat_3: "u3",
  winner_1: "0", from_1: "1", value_1: "25",
  winner_2: "wall",
  winner_3: "2", from_3: "self", value_3: "30",
  winner_4: "3", from_4: "0", value_4: "25",
};

describe("logging a table's scores", () => {
  it("works out the points and keeps them in the seats the player saw", async () => {
    const store = fakeLadder([season]);
    expect(await logScores(store, table, "u1", form(fields), now)).toEqual({ ok: true, message: "Scores saved. The ladder is updated." });
    const [row] = store.rows;
    expect(row.players.map((p) => p.name)).toEqual(["Cat", "Ann", "Bea", "Dot"]);
    expect(row.points).toEqual([100 - 60 - 50, -50 - 60 - 25, -25 + 180 - 25, -25 - 60 + 100]);
    expect(row).toMatchObject({ seasonId: "s1", gameId: "g1", playedOn: "2026-12-01" });
  });

  it("refuses a second log, a stranger, and a seat list that doesn't match the table", async () => {
    const store = fakeLadder([season]);
    await logScores(store, table, "u1", form(fields), now);
    expect((await logScores(store, table, "u0", form(fields), now)).message).toMatch(/already in/);
    const fresh = fakeLadder([season]);
    expect((await logScores(fresh, table, "u9", form(fields), now)).message).toMatch(/Only the players/);
    expect((await logScores(fresh, table, "u0", form({ ...fields, seat_3: "u9" }), now)).message).toMatch(/players at this table changed/);
    expect((await logScores(fresh, table, "u0", form({ ...fields, seat_3: "u2" }), now)).message).toMatch(/players at this table changed/);
    expect((await logScores(fresh, table, "u0", form({ ...fields, value_1: "" }), now)).message).toMatch(/Game 1/);
    expect(fresh.rows).toHaveLength(0);
  });

  it("lets the admin fix and remove a session", async () => {
    const store = fakeLadder([season]);
    await logScores(store, table, "u1", form(fields), now);
    const id = store.rows[0].id;
    expect((await fixScores(store, id, form({ ...fields, winner_1: "wall", winner_3: "wall", winner_4: "wall" }), "admin")).ok).toBe(true);
    expect(store.rows[0].points).toEqual([0, 0, 0, 0]);
    expect((store.rows[0].games as GameResult[])[0]).toEqual({ wall: true });
    expect((await fixScores(store, id, form({ ...fields, value_3: "33" }), "admin")).message).toMatch(/Game 3/);
    expect((await removeScores(store, id)).ok).toBe(true);
    expect(store.rows).toHaveLength(0);
    expect((await removeScores(store, id)).ok).toBe(false);
  });
});

describe("running seasons", () => {
  const sf = { name: "Spring", startsOn: "2027-01-24", weeks: "6", bestPerWeek: "2", minForAverage: "3" };
  it("creates a season after the last one, but not over it", async () => {
    const store = fakeLadder([season]);
    expect(await createSeason(store, sf, "admin")).toMatchObject({ ok: true, id: "season-1" });
    expect(store.seasonRows[1]).toMatchObject({ startsOn: "2027-01-24", endsOn: "2027-03-06", status: "active" });
    expect((await createSeason(store, { ...sf, name: "Clash", startsOn: "2027-01-10" }, "admin")).message).toMatch(/overlaps Winter/);
  });

  it("won't move a season's dates away from scores already logged", async () => {
    const store = fakeLadder([season]);
    await logScores(store, table, "u1", form(fields), now);
    const r = await editSeason(store, "s1", { name: "Winter", startsOn: "2026-12-06", weeks: "6", bestPerWeek: "1", minForAverage: "3" });
    expect(r.message).toMatch(/1 logged session falls outside/);
    expect((await editSeason(store, "s1", { name: "Winter league", startsOn: "2026-11-29", weeks: "9", bestPerWeek: "1", minForAverage: "4" })).ok).toBe(true);
    expect(store.seasonRows[0]).toMatchObject({ name: "Winter league", endsOn: "2027-01-30", bestPerWeek: 1, status: "active" });
  });

  it("ends a season early, freezing its scores, and can reopen it", async () => {
    const store = fakeLadder([season]);
    expect((await endSeason(store, "s1", "2026-12-20")).ok).toBe(true);
    expect(store.seasonRows[0]).toMatchObject({ status: "closed", endsOn: "2026-12-20" });
    expect((await logScores(store, table, "u1", form(fields), now)).message).toMatch(/closed/);
    expect((await endSeason(store, "s1", "2026-12-21")).ok).toBe(false);
    expect((await reopenSeason(store, "s1")).ok).toBe(true);
    expect((await logScores(store, table, "u1", form(fields), now)).ok).toBe(true);
  });
});
