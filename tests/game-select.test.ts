import { describe, expect, it } from "vitest";
import { GAME_SELECT } from "@/lib/data";

// game_players has two links to profiles (user_id, and added_by from seat-management.sql). An embed that
// doesn't name which one is refused by Supabase as ambiguous, and every table page 404s.
describe("GAME_SELECT", () => {
  it("names which link to follow for every profiles embed", () => {
    const embeds = GAME_SELECT.match(/profiles[!(][^(]*\(/g) ?? [];
    expect(embeds.length).toBe(2);
    for (const e of embeds) expect(e).toMatch(/^profiles!/);
    expect(GAME_SELECT).toContain("game_players(user_id, profiles!user_id(display_name))");
  });
});
