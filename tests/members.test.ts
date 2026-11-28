import { describe, expect, it } from "vitest";
import { NO_SETTINGS, currentSale, grantMonths, isMember, memberStanding, membershipProductAt, parseSale, paymentsDue, setPaidThrough, shiftMonth } from "@/lib/members";
import { NOW, day, member } from "./membership-helpers";

describe("memberStanding", () => {
  it("needs both approval and a paid-up month to be a member", () => {
    expect(memberStanding("pending", member(), NOW).kind).toBe("pending");
    expect(memberStanding("rejected", member(), NOW).kind).toBe("rejected");
    expect(memberStanding("approved", null, NOW).kind).toBe("unpaid");
    expect(memberStanding("approved", member(), NOW).kind).toBe("active");
    expect(isMember(memberStanding("pending", member(), NOW))).toBe(false);
    expect(isMember(memberStanding("approved", null, NOW))).toBe(false);
    expect(isMember(memberStanding("approved", member(), NOW))).toBe(true);
  });

  it("counts the grace days, then lapses", () => {
    expect(memberStanding("approved", member({ paidThrough: day(-1) }), NOW).kind).toBe("grace");
    expect(isMember(memberStanding("approved", member({ paidThrough: day(-1) }), NOW))).toBe(true);
    expect(memberStanding("approved", member({ paidThrough: day(-4) }), NOW).kind).toBe("expired");
  });

  it("treats a missing status (before admin.sql is run) as approved", () => {
    expect(memberStanding(undefined, member(), NOW).kind).toBe("active");
  });
});

describe("sale price", () => {
  const sale = { salePriceCents: 3500, saleLabel: "Holiday sale", saleStartsAt: day(-1), saleEndsAt: day(5) };

  it("charges the regular $50 with no sale", () => {
    expect(membershipProductAt(NO_SETTINGS, NOW).priceCents).toBe(5000);
  });

  it("charges the sale price only while the sale runs", () => {
    expect(membershipProductAt(sale, NOW)).toMatchObject({ id: "membership-month", priceCents: 3500 });
    expect(currentSale({ ...sale, saleStartsAt: day(1) }, NOW)).toBeNull();
    expect(currentSale({ ...sale, saleEndsAt: day(-0.5) }, NOW)).toBeNull();
    expect(currentSale({ ...sale, saleStartsAt: null, saleEndsAt: null }, NOW)?.priceCents).toBe(3500);
  });

  it("checks the admin's sale form", () => {
    const base = { label: "", starts: null, ends: null };
    expect(parseSale({ ...base, price: "35.50" })).toMatchObject({ salePriceCents: 3550 });
    expect(parseSale({ ...base, price: "" })).toEqual(NO_SETTINGS);
    expect(parseSale({ ...base, price: "abc" })).toMatch(/dollars/);
    expect(parseSale({ ...base, price: "0" })).toMatch(/more than \$0/);
    expect(parseSale({ ...base, price: "50" })).toMatch(/less than the regular/);
    expect(parseSale({ ...base, price: "35", starts: new Date(day(3)), ends: new Date(day(1)) })).toMatch(/end after/);
  });
});

describe("fee waivers", () => {
  it("free months stack onto paid time like a payment", () => {
    const m = grantMonths(member({ paidThrough: "2026-03-30T12:00:00.000Z" }), "u1", NOW, 2);
    expect(m.paidThrough).toBe("2026-05-30T12:00:00.000Z");
  });

  it("free months start today for someone who never paid", () => {
    expect(grantMonths(null, "u2", NOW, 1).paidThrough).toBe("2026-04-10T12:00:00.000Z");
  });

  it("refuses odd month counts", () => {
    expect(() => grantMonths(null, "u2", NOW, 0)).toThrow();
    expect(() => grantMonths(null, "u2", NOW, 13)).toThrow();
    expect(() => grantMonths(null, "u2", NOW, 1.5)).toThrow();
  });

  it("sets a date directly, keeping reminder settings", () => {
    const m = setPaidThrough(member({ remindersEnabled: false }), "u1", NOW, new Date("2026-06-01T03:59:59.000Z"));
    expect(m).toMatchObject({ paidThrough: "2026-06-01T03:59:59.000Z", remindersEnabled: false, startedAt: "2026-01-10T12:00:00.000Z" });
    expect(() => setPaidThrough(null, "u1", NOW, new Date("2029-01-01"))).toThrow(/two years/);
  });
});

describe("who needs to pay", () => {
  // NOW is 2026-03-10.
  const people = [
    { id: "never", status: "approved" as const },
    { id: "due", status: "approved" as const },
    { id: "later", status: "approved" as const },
    { id: "overdue", status: "approved" as const },
    { id: "pending", status: "pending" as const },
  ];
  const paid = new Map([
    ["due", member({ userId: "due", paidThrough: "2026-03-20T12:00:00.000Z" })],
    ["later", member({ userId: "later", paidThrough: "2026-04-05T12:00:00.000Z" })],
    ["overdue", member({ userId: "overdue", paidThrough: "2026-02-20T12:00:00.000Z" })],
    ["pending", member({ userId: "pending", paidThrough: "2026-03-15T12:00:00.000Z" })],
  ]);

  it("this month: never paid, overdue, then due by date; skips people not approved", () => {
    const rows = paymentsDue(people, paid, "2026-03", NOW);
    expect(rows.map((r) => [r.person.id, r.reason])).toEqual([["never", "never_paid"], ["overdue", "overdue"], ["due", "due"]]);
  });

  it("next month: only people whose month ends then", () => {
    expect(paymentsDue(people, paid, "2026-04", NOW).map((r) => r.person.id)).toEqual(["later"]);
  });

  it("uses club time for the month a payment falls in", () => {
    const edge = new Map([["due", member({ userId: "due", paidThrough: "2026-04-01T02:00:00.000Z" })]]); // Mar 31, 10 PM Eastern
    expect(paymentsDue([{ id: "due", status: "approved" }], edge, "2026-03", NOW).map((r) => r.person.id)).toEqual(["due"]);
  });

  it("steps months across a year", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});
