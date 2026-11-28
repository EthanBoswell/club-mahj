import { describe, expect, it, vi } from "vitest";
import type { AdminStore, Adjustment, MemberRecord } from "@/lib/admin/store";
import { approveMember, changePaidThrough, rejectMember, saveSale, waiveMonths } from "@/lib/admin/service";
import { NO_SETTINGS, type ClubSettings } from "@/lib/members";
import { NOW, fakeMembershipStore, member } from "./membership-helpers";

function fakeAdmin(people: MemberRecord[]) {
  const rows = new Map(people.map((p) => [p.id, { ...p }]));
  const log: Adjustment[] = [];
  let settings: ClubSettings = NO_SETTINGS;
  const store: AdminStore & { rows: typeof rows; log: Adjustment[]; settings: () => ClubSettings } = {
    rows, log, settings: () => settings,
    async listMembers() { return [...rows.values()]; },
    async getMember(id) { return rows.get(id) ?? null; },
    async setStatus(id, status) { rows.get(id)!.status = status; },
    async logAdjustment(a) { log.push(a); },
    async getSettings() { return settings; },
    async saveSettings(s) { settings = s; },
  };
  return store;
}

const person = (over: Partial<MemberRecord> = {}): MemberRecord => ({
  id: "u1", displayName: "Mae", email: "mae@club.example", city: null, status: "pending", isAdmin: false, joinedAt: NOW.toISOString(), ...over,
});
const template = () => ({ subject: "approved", text: "t", html: "h" });

function deps(people = [person()], send?: ReturnType<typeof vi.fn>) {
  return { admin: fakeAdmin(people), memberships: fakeMembershipStore(), approvalEmail: template, send, now: () => NOW };
}

describe("approving members", () => {
  it("approves and emails the link to pay", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const d = deps([person()], send);
    const r = await approveMember(d, "admin", "u1");
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("emailed") });
    expect(d.admin.rows.get("u1")?.status).toBe("approved");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "mae@club.example", subject: "approved" }));
  });

  it("keeps the approval when the email fails, and says so", async () => {
    const d = deps([person()], vi.fn().mockRejectedValue(new Error("smtp down")));
    const r = await approveMember(d, "admin", "u1");
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("did not send") });
    expect(d.admin.rows.get("u1")?.status).toBe("approved");
  });

  it("approves without email when email is not set up", async () => {
    const d = deps();
    expect((await approveMember(d, "admin", "u1")).message).toMatch(/not set up/);
    expect(d.admin.rows.get("u1")?.status).toBe("approved");
  });

  it("doesn't email someone already approved", async () => {
    const send = vi.fn();
    await approveMember(deps([person({ status: "approved" })], send), "admin", "u1");
    expect(send).not.toHaveBeenCalled();
  });

  it("declines, but never the admin themselves", async () => {
    const d = deps([person(), person({ id: "admin", isAdmin: true, status: "approved" })]);
    expect((await rejectMember(d, "admin", "u1")).ok).toBe(true);
    expect(d.admin.rows.get("u1")?.status).toBe("rejected");
    expect((await rejectMember(d, "admin", "admin")).ok).toBe(false);
    expect(d.admin.rows.get("admin")?.status).toBe("approved");
  });
});

describe("waiving the fee", () => {
  it("gives free months and logs who did it and why", async () => {
    const d = deps([person({ status: "approved" })]);
    const r = await waiveMonths(d, "admin", "u1", 2, " holiday sale ");
    expect(r.ok).toBe(true);
    expect(d.memberships.rows.get("u1")?.paidThrough).toBe("2026-05-10T12:00:00.000Z");
    expect(d.admin.log).toEqual([expect.objectContaining({
      userId: "u1", adminId: "admin", kind: "grant_months", months: 2, paidThroughBefore: null,
      paidThroughAfter: "2026-05-10T12:00:00.000Z", note: "holiday sale",
    })]);
  });

  it("refuses a bad month count without saving or logging", async () => {
    const d = deps();
    expect((await waiveMonths(d, "admin", "u1", 0, "")).ok).toBe(false);
    expect(d.memberships.saves).toHaveLength(0);
    expect(d.admin.log).toHaveLength(0);
  });

  it("sets a paid-through date for someone who paid another way", async () => {
    const d = deps();
    d.memberships.rows.set("u1", member());
    const r = await changePaidThrough(d, "admin", "u1", new Date("2026-07-01T03:59:59.000Z"), "paid cash");
    expect(r.ok).toBe(true);
    expect(d.memberships.rows.get("u1")?.paidThrough).toBe("2026-07-01T03:59:59.000Z");
    expect(d.admin.log[0]).toMatchObject({ kind: "set_paid_through", paidThroughBefore: member().paidThrough, note: "paid cash" });
  });

  it("needs a date and a real person", async () => {
    expect((await changePaidThrough(deps(), "admin", "u1", null, "")).ok).toBe(false);
    expect((await waiveMonths(deps(), "admin", "nobody", 1, "")).ok).toBe(false);
  });
});

describe("sale price", () => {
  it("saves a valid sale and refuses a bad one", async () => {
    const admin = fakeAdmin([]);
    expect((await saveSale(admin, { price: "35", label: "Holiday", starts: null, ends: null })).ok).toBe(true);
    expect(admin.settings().salePriceCents).toBe(3500);
    expect((await saveSale(admin, { price: "60", label: "", starts: null, ends: null })).ok).toBe(false);
    expect(admin.settings().salePriceCents).toBe(3500);
    expect((await saveSale(admin, { price: "", label: "", starts: null, ends: null })).message).toMatch(/removed/);
    expect(admin.settings()).toEqual(NO_SETTINGS);
  });
});
