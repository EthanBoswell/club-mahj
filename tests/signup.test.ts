import { describe, expect, it } from "vitest";
import { CLOSED_SIGNUP, parseSignup, signupOffer } from "@/lib/signup";

const NOW = new Date("2026-12-11T18:00:00Z");
const END = new Date("2027-01-01T04:59:59Z"); // Dec 31, 11:59:59 PM Eastern

describe("open sign-up", () => {
  it("is closed by default, so approval works as before", () => {
    expect(signupOffer(CLOSED_SIGNUP, NOW)).toEqual({ instant: false, freeUntil: null });
  });

  it("offers instant approval and free time until the date", () => {
    expect(signupOffer({ autoApprove: true, freeMembershipUntil: END.toISOString() }, NOW)).toEqual({ instant: true, freeUntil: END });
  });

  it("stops offering free time once the date has passed", () => {
    expect(signupOffer({ autoApprove: true, freeMembershipUntil: END.toISOString() }, new Date("2027-01-02T00:00:00Z")).freeUntil).toBeNull();
  });

  it("checks the admin's form", () => {
    expect(parseSignup({ autoApprove: true, freeUntil: END, rawDate: "2026-12-31" }, NOW)).toEqual({ autoApprove: true, freeMembershipUntil: END.toISOString() });
    expect(parseSignup({ autoApprove: false, freeUntil: null, rawDate: "" }, NOW)).toEqual(CLOSED_SIGNUP);
    expect(parseSignup({ autoApprove: true, freeUntil: new Date("2026-12-01T00:00:00Z"), rawDate: "2026-12-01" }, NOW)).toMatch(/future/);
    expect(parseSignup({ autoApprove: true, freeUntil: null, rawDate: "2026-02-31" }, NOW)).toMatch(/real date/);
  });
});
