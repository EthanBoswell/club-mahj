import { describe, expect, it } from "vitest";
import {
  canLogScores, gamePoints, gamesFromForm, playerWeeks, seasonFromForm, seasonOverlap, seasonPhase, sessionPoints, standings,
  weekNumber, type GameResult, type LoggedSession, type Season,
} from "@/lib/ladder";
import { demoLadder } from "@/lib/ladder-store";

const season: Season = {
  id: "s1", name: "Winter", startsOn: "2026-11-29", endsOn: "2027-01-23", bestPerWeek: 2, minForAverage: 3, status: "active",
};

const names = ["Ann", "Bea", "Cat", "Dot", "Eve", "Fay"];
const p = (i: number) => ({ userId: `u${i}`, name: names[i] });
let n = 0;
/** A session where the given seats score the given points. */
const logged = (playedOn: string, seats: number[], points: number[]): LoggedSession => ({
  id: `ls${++n}`, gameId: `g${n}`, playedOn, players: seats.map(p), games: [], points,
});

describe("scoring a game", () => {
  it("makes the discarder pay double and the others single", () => {
    expect(gamePoints({ winner: 0, value: 25, from: 2, jokerless: false })).toEqual([100, -25, -50, -25]);
  });
  it("makes everyone pay double on a self-drawn hand", () => {
    expect(gamePoints({ winner: 3, value: 30, from: "self", jokerless: false })).toEqual([-60, -60, -60, 180]);
  });
  it("doubles every payment for a jokerless hand", () => {
    expect(gamePoints({ winner: 1, value: 25, from: 0, jokerless: true })).toEqual([-100, 200, -50, -50]);
    expect(gamePoints({ winner: 1, value: 25, from: "self", jokerless: true })).toEqual([-100, 300, -100, -100]);
  });
  it("pays nothing for a wall game", () => {
    expect(gamePoints({ wall: true })).toEqual([0, 0, 0, 0]);
  });
  it("adds a session up, and the table always nets to zero", () => {
    const games: GameResult[] = [
      { winner: 0, value: 25, from: 1, jokerless: false },
      { winner: 2, value: 30, from: "self", jokerless: false },
      { wall: true },
      { winner: 0, value: 35, from: 3, jokerless: true },
    ];
    const pts = sessionPoints(games);
    expect(pts).toEqual([100 - 60 + 280, -50 - 60 - 70, -25 + 180 - 70, -25 - 60 - 140]);
    expect(pts.reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe("reading the score form", () => {
  const form = (f: Record<string, string>) => (k: string) => f[k] ?? null;
  const full = {
    winner_1: "0", from_1: "2", value_1: "25",
    winner_2: "wall",
    winner_3: "3", from_3: "self", value_3: "40", jokerless_3: "on",
    winner_4: "1", from_4: "0", value_4: "30",
  };
  it("reads four games", () => {
    expect(gamesFromForm(form(full))).toEqual([
      { winner: 0, value: 25, from: 2, jokerless: false },
      { wall: true },
      { winner: 3, value: 40, from: "self", jokerless: true },
      { winner: 1, value: 30, from: 0, jokerless: false },
    ]);
  });
  it("explains what's missing or wrong", () => {
    expect(gamesFromForm(form({ ...full, winner_4: "" }))).toMatch(/Game 4: pick who won/);
    expect(gamesFromForm(form({ ...full, value_1: "27" }))).toMatch(/Game 1: enter the hand's value/);
    expect(gamesFromForm(form({ ...full, value_1: "500" }))).toMatch(/Game 1/);
    expect(gamesFromForm(form({ ...full, from_4: "1" }))).toMatch(/Game 4: the winner can't have thrown/);
    expect(gamesFromForm(form({ ...full, from_1: "" }))).toMatch(/Game 1: pick who threw/);
    expect(gamesFromForm(form({ ...full, winner_2: "7" }))).toMatch(/Game 2/);
  });
});

describe("seasons", () => {
  it("starts on the Sunday and runs whole weeks", () => {
    expect(seasonFromForm({ name: " Winter ", startsOn: "2026-12-02", weeks: "8", bestPerWeek: "2", minForAverage: "3" }))
      .toEqual({ name: "Winter", startsOn: "2026-11-29", endsOn: "2027-01-23", bestPerWeek: 2, minForAverage: 3 });
  });
  it("keeps seasons to 5 to 9 weeks", () => {
    expect(seasonFromForm({ name: "W", startsOn: "2026-12-02", weeks: "4", bestPerWeek: "2", minForAverage: "3" })).toMatch(/5 to 9 weeks/);
    expect(seasonFromForm({ name: "W", startsOn: "2026-12-02", weeks: "10", bestPerWeek: "2", minForAverage: "3" })).toMatch(/5 to 9 weeks/);
    expect(seasonFromForm({ name: "", startsOn: "2026-12-02", weeks: "6", bestPerWeek: "2", minForAverage: "3" })).toMatch(/name/);
    expect(seasonFromForm({ name: "W", startsOn: "2026-02-30", weeks: "6", bestPerWeek: "2", minForAverage: "3" })).toMatch(/date/);
  });
  it("spots overlapping seasons", () => {
    expect(seasonOverlap([season], { startsOn: "2027-01-17", endsOn: "2027-02-27" })?.id).toBe("s1");
    expect(seasonOverlap([season], { startsOn: "2027-01-24", endsOn: "2027-02-27" })).toBeNull();
    expect(seasonOverlap([season], { startsOn: "2026-11-29", endsOn: "2027-01-30" }, "s1")).toBeNull();
  });
  it("numbers the weeks from Sunday and knows its phase", () => {
    expect(weekNumber(season, "2026-11-29")).toBe(1);
    expect(weekNumber(season, "2026-12-05")).toBe(1);
    expect(weekNumber(season, "2026-12-06")).toBe(2);
    expect(seasonPhase(season, "2026-11-28")).toBe("upcoming");
    expect(seasonPhase(season, "2026-12-10")).toBe("live");
    expect(seasonPhase(season, "2027-01-24")).toBe("finished");
    expect(seasonPhase({ ...season, status: "closed" }, "2026-12-10")).toBe("closed");
  });
});

describe("standings", () => {
  it("counts only each player's best 2 sessions in a week", () => {
    const sessions = [
      logged("2026-11-30", [0, 1, 2, 3], [50, -10, -20, -20]),
      logged("2026-12-01", [0, 1, 2, 3], [-40, 20, 10, 10]),
      logged("2026-12-02", [0, 1, 2, 3], [30, 0, -10, -20]),
    ];
    const b = standings(season, sessions, "2026-12-03");
    expect(b.points.find((r) => r.userId === "u0")).toMatchObject({ total: 80, sessions: 3, average: 13.3 });
    expect(b.points.find((r) => r.userId === "u1")).toMatchObject({ total: 20 });
    expect(b.points[0].name).toBe("Ann");
  });

  it("counts best sessions separately in each week", () => {
    const sessions = [
      logged("2026-11-30", [0, 1, 2, 3], [10, 0, 0, -10]),
      logged("2026-12-01", [0, 1, 2, 3], [20, 0, 0, -20]),
      logged("2026-12-02", [0, 1, 2, 3], [30, 0, 0, -30]),
      logged("2026-12-07", [0, 1, 2, 3], [5, 0, 0, -5]),
    ];
    expect(standings(season, sessions, "2026-12-08").points[0]).toMatchObject({ userId: "u0", total: 55 });
  });

  it("only puts players with 3 sessions on the average board", () => {
    const sessions = [
      logged("2026-11-30", [0, 1, 2, 3], [10, 0, 0, -10]),
      logged("2026-12-01", [0, 1, 4, 5], [10, 90, -50, -50]),
      logged("2026-12-02", [0, 2, 3, 4], [10, 0, 0, -10]),
    ];
    const b = standings(season, sessions, "2026-12-03");
    expect(b.average.map((r) => r.name)).toEqual(["Ann"]);
    expect(b.points[0].name).toBe("Bea");
  });

  it("shares a place on a full tie, and breaks a points tie on average", () => {
    const tie = standings(season, [logged("2026-11-30", [0, 1, 2, 3], [20, 20, -20, -20])], "2026-12-01");
    expect(tie.points.map((r) => [r.name, r.rank])).toEqual([["Ann", 1], ["Bea", 1], ["Cat", 3], ["Dot", 3]]);

    // Ann and Bea both total 20, but Bea's sessions average higher.
    const s = [
      logged("2026-11-30", [0, 1, 2, 3], [10, 20, -10, -20]),
      logged("2026-12-01", [0, 2, 3, 4], [10, 0, 0, -10]),
      logged("2026-12-02", [0, 2, 3, 5], [-30, 0, 0, 30]),
    ];
    const b = standings(season, s, "2026-12-03");
    expect(b.points.slice(0, 2).map((r) => [r.name, r.rank])).toEqual([["Fay", 1], ["Bea", 2]]);
    expect(b.points.find((r) => r.name === "Ann")).toMatchObject({ total: 20, rank: 3 });
  });

  it("shows who moved since the week began, and who is new", () => {
    const week1 = [
      logged("2026-11-30", [0, 1, 2, 3], [60, 20, -30, -50]),
    ];
    const week2 = [
      logged("2026-12-07", [3, 2, 4, 5], [150, 30, -80, -100]),
    ];
    const b = standings(season, [...week1, ...week2], "2026-12-09");
    const row = (name: string) => b.points.find((r) => r.name === name)!;
    expect(row("Dot")).toMatchObject({ rank: 1, moved: 3 });
    expect(row("Ann")).toMatchObject({ rank: 2, moved: -1 });
    expect(row("Bea")).toMatchObject({ rank: 3, moved: -1 });
    expect(row("Cat")).toMatchObject({ rank: 4, moved: -1 });
    expect(row("Eve").moved).toBeNull();
    expect(b.week).toBe(2);
  });

  it("has no arrows in the first week, and ignores tables outside the season", () => {
    const b = standings(season, [logged("2026-11-30", [0, 1, 2, 3], [10, 0, 0, -10]), logged("2026-11-20", [0, 1, 2, 3], [999, 0, 0, -999])], "2026-12-01");
    expect(b.points.every((r) => r.moved === null)).toBe(true);
    expect(b.points[0].total).toBe(10);
    expect(b.weeks).toBe(8);
  });

  it("shows a player which sessions counted each week", () => {
    const sessions = [
      logged("2026-11-30", [0, 1, 2, 3], [10, 0, 0, -10]),
      logged("2026-12-01", [0, 1, 2, 3], [-20, 20, 0, 0]),
      logged("2026-12-02", [0, 1, 2, 3], [30, 0, 0, -30]),
    ];
    expect(playerWeeks(season, sessions, "u0")).toEqual([{ week: 1, sessions: [
      { playedOn: "2026-11-30", points: 10, counted: true, gameId: sessions[0].gameId },
      { playedOn: "2026-12-01", points: -20, counted: false, gameId: sessions[1].gameId },
      { playedOn: "2026-12-02", points: 30, counted: true, gameId: sessions[2].gameId },
    ] }]);
  });

  it("gives preview mode a believable board", () => {
    const { season: s, sessions } = demoLadder(new Date("2026-12-10T17:00:00Z"));
    const b = standings(s, sessions, "2026-12-10");
    expect(b.week).toBe(3);
    expect(b.points.length).toBe(8);
    expect(b.points.some((r) => (r.moved ?? 0) !== 0)).toBe(true);
    for (const x of sessions) expect(x.points.reduce((a, c) => a + c, 0)).toBe(0);
  });
});

describe("who may log a table", () => {
  const table: { sessionId: string | null; status: string; startsAt: string; playerIds: string[] } = { sessionId: "cal1", status: "open", startsAt: "2026-12-01T23:00:00Z", playerIds: ["u0", "u1", "u2", "u3"] };
  const base = { table, userId: "u0", playedOn: "2026-12-01", seasons: [season], alreadyLogged: false, now: new Date("2026-12-02T02:00:00Z") };
  it("lets a player at a full calendar table log it once it has started", () => {
    expect(canLogScores(base)).toEqual({ ok: true, season });
  });
  it("refuses everything else, with a reason", () => {
    const why = (over: Partial<typeof base>) => { const r = canLogScores({ ...base, ...over }); return r.ok ? "ok" : r.reason; };
    expect(why({ playedOn: "2027-02-01" })).toMatch(/isn't in a ladder season/);
    expect(why({ seasons: [{ ...season, status: "closed" }] })).toMatch(/closed/);
    expect(why({ table: { ...table, sessionId: null } })).toMatch(/club calendar/);
    expect(why({ table: { ...table, status: "cancelled" } })).toMatch(/cancelled/);
    expect(why({ userId: "u9" })).toMatch(/Only the players/);
    expect(why({ table: { ...table, playerIds: ["u0", "u1", "u2"] } })).toMatch(/4 players/);
    expect(why({ now: new Date("2026-12-01T22:00:00Z") })).toMatch(/started/);
    expect(why({ alreadyLogged: true })).toMatch(/already in/);
  });
});
