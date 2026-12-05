import { describe, expect, it } from "vitest";
import { askState, dropInProduct, joinRequestEmail, parseDropInFee, requestAnswerEmail } from "@/lib/table-requests";

const req = (status: string, createdAt = "2026-12-01T00:00:00Z", feeCents: number | null = null) =>
  ({ id: `r-${createdAt}`, status: status as any, feeCents, createdAt });
const open = { full: false, rejected: false };

describe("parseDropInFee", () => {
  it("reads dollars into cents", () => {
    expect(parseDropInFee("10")).toBe(1000);
    expect(parseDropInFee("$7.50")).toBe(750);
    expect(parseDropInFee(" 0 ")).toBe(0);
  });
  it("refuses junk and huge fees", () => {
    expect(typeof parseDropInFee("ten")).toBe("string");
    expect(typeof parseDropInFee("-5")).toBe("string");
    expect(typeof parseDropInFee("10.555")).toBe("string");
    expect(typeof parseDropInFee("5000")).toBe("string");
  });
});

describe("askState", () => {
  it("offers to ask when there is no request", () => {
    expect(askState([], open)).toEqual({ kind: "ask" });
  });
  it("shows a pending request", () => {
    expect(askState([req("pending")], open)).toMatchObject({ kind: "pending" });
  });
  it("asks an accepted non-member to pay the fee stored on the request", () => {
    expect(askState([req("accepted", undefined, 1000)], { full: true, rejected: false })).toMatchObject({ kind: "pay", feeCents: 1000 });
  });
  it("lets someone ask again after withdrawing, but not after being declined", () => {
    expect(askState([req("withdrawn")], open)).toEqual({ kind: "ask" });
    expect(askState([req("declined", "2026-12-01T00:00:00Z"), req("withdrawn", "2026-12-02T00:00:00Z")], open)).toEqual({ kind: "declined" });
  });
  it("uses the latest request", () => {
    expect(askState([req("withdrawn", "2026-12-01T00:00:00Z"), req("pending", "2026-12-02T00:00:00Z")], open)).toMatchObject({ kind: "pending" });
  });
  it("says when the table is full or the account was rejected", () => {
    expect(askState([], { full: true, rejected: false })).toEqual({ kind: "full" });
    expect(askState([], { full: false, rejected: true })).toEqual({ kind: "rejected" });
  });
  it("flags a payment that couldn't be seated", () => {
    expect(askState([req("paid")], open)).toEqual({ kind: "paid_not_seated" });
  });
});

describe("drop-in product and emails", () => {
  it("prices the drop-in from the request", () => {
    expect(dropInProduct(1250, "Renee's table")).toMatchObject({ id: "open-play-drop-in", priceCents: 1250, note: "Renee's table" });
  });
  it("tells the host who asked and what happens if they accept", () => {
    const m = joinRequestEmail({ hostName: "Renee", requesterName: "Jo <b>", member: false, tableTitle: "Renee's table", when: "Sat", note: "hi", url: "https://x/games/1" });
    expect(m.subject).toBe("Jo <b> asked to join your table");
    expect(m.text).toContain("drop-in fee");
    expect(m.text).toContain("https://x/games/1");
    expect(m.html).toContain("Jo &lt;b&gt;");
  });
  it("asks an accepted guest to pay", () => {
    const m = requestAnswerEmail({ name: "Jo", status: "accepted", tableTitle: "T", when: "Sat", feeCents: 1000, url: "https://x/games/1" });
    expect(m.text).toContain("$10 drop-in fee");
  });
  it("lets a declined player down gently", () => {
    expect(requestAnswerEmail({ status: "declined", tableTitle: "T", when: "Sat", feeCents: null, url: "u" }).text).toContain("can't fit you");
  });
});
