import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  ADD_REASONS, REMOVE_REASONS, canTakeBack, describeChange, giveUpNote, isAddReason, isRemoveReason, isUserId,
  seatAddedEmail, seatGivenUpEmail, seatRemovedEmail, tableMovedEmail,
} from "@/lib/seats";

const sql = readFileSync("supabase/seat-management.sql", "utf8");

describe("seat reasons", () => {
  it("match the reasons the database accepts", () => {
    for (const k of Object.keys(ADD_REASONS)) expect(sql).toContain(`'${k}'`);
    for (const k of Object.keys(REMOVE_REASONS)) expect(sql).toContain(`'${k}'`);
  });
  it("only accept known reasons", () => {
    expect(isAddReason("paid_in_person")).toBe(true);
    expect(isAddReason("toString")).toBe(false);
    expect(isRemoveReason("no_show")).toBe(true);
    expect(isRemoveReason("paid_in_person")).toBe(false);
  });
  it("only accept user ids", () => {
    expect(isUserId("00000000-0000-0000-0000-00000000000a")).toBe(true);
    expect(isUserId("x' or 1=1")).toBe(false);
  });
});

describe("taking a seat back", () => {
  const at = (action: string, createdAt: string) => ({ action: action as any, createdAt });
  const ok = { full: false, open: true, started: false };
  it("works when the latest change was giving it up and a seat is open", () => {
    expect(canTakeBack([at("added", "2026-12-01"), at("gave_up", "2026-12-02")], ok)).toBe(true);
  });
  it("not after taking it back already, or being removed", () => {
    expect(canTakeBack([at("gave_up", "2026-12-01"), at("took_back", "2026-12-02")], ok)).toBe(false);
    expect(canTakeBack([at("removed", "2026-12-02")], ok)).toBe(false);
  });
  it("not once the seat is taken, the table has started, or it was cancelled", () => {
    const gave = [at("gave_up", "2026-12-02")];
    expect(canTakeBack(gave, { ...ok, full: true })).toBe(false);
    expect(canTakeBack(gave, { ...ok, started: true })).toBe(false);
    expect(canTakeBack(gave, { ...ok, open: false })).toBe(false);
  });
});

describe("wording", () => {
  it("describes each change with its reason and note", () => {
    expect(describeChange({ name: "Jo", action: "added", reason: "paid_in_person", note: "cash", byName: "Renee" }))
      .toBe('Renee added Jo: Paid the drop-in fee in person · "cash"');
    expect(describeChange({ name: "Jo", action: "removed", reason: "no_show", note: null, byName: null }))
      .toBe("The host removed Jo: Didn't show up");
    expect(describeChange({ name: "Jo", action: "gave_up", reason: null, note: null, byName: "Jo" })).toBe("Jo gave up their seat");
  });
  it("tells a paying player they get a credit, not a refund", () => {
    expect(giveUpNote(1000)).toMatch(/\$10.*credit.*not a refund/);
    expect(giveUpNote(null)).not.toMatch(/credit/);
  });
  it("emails the host, the person added or removed, and the players when the time changes", () => {
    const base = { tableTitle: "Renee's table", when: "Sat, Dec 12, 2:00 PM", url: "https://x/games/1" };
    const given = seatGivenUpEmail({ ...base, hostName: "Renee", playerName: "Jo" }).text;
    expect(given).toContain("Jo gave up their seat at Renee's table");
    expect(given).toContain("The seat is open again");
    expect(seatGivenUpEmail({ ...base, playerName: "Jo", tookBack: true }).subject).toBe("Jo is back at your table");
    expect(seatAddedEmail({ ...base, byName: "Renee", held: true, feeCents: 1000 }).text).toContain("Pay the $10 drop-in fee");
    expect(seatAddedEmail({ ...base, byName: "Renee", held: false }).subject).toContain("You've got a seat");
    expect(seatRemovedEmail({ ...base, creditCents: 1000 }).text).toContain("credit for your next drop-in seat");
    expect(seatRemovedEmail({ ...base }).text).not.toContain("credit");
    expect(tableMovedEmail({ ...base, was: "Sat 2 PM", now: "Sun 6 PM" }).text).toContain("moved from Sat 2 PM to Sun 6 PM");
  });
});
