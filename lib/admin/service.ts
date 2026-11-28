import type { Mailer } from "@/lib/payments/membership-service";
import type { MembershipStore } from "@/lib/payments/memberships";
import { grantMonths, parseSale, setPaidThrough } from "@/lib/members";
import type { AdminStore } from "./store";

export type AdminDeps = {
  admin: AdminStore;
  memberships: MembershipStore;
  /** Leave out when email is not set up; approval still goes through. */
  send?: Mailer;
  approvalEmail: (input: { name?: string }) => { subject: string; text: string; html: string };
  now?: () => Date;
};

export type Result = { ok: true; message: string } | { ok: false; message: string };
const ok = (message: string): Result => ({ ok: true, message });
const no = (message: string): Result => ({ ok: false, message });

/** Approves someone and emails them the link to pay. A failed email never undoes the approval. */
export async function approveMember(deps: AdminDeps, adminId: string, userId: string): Promise<Result> {
  const m = await deps.admin.getMember(userId);
  if (!m) return no("That person was not found.");
  if (m.status === "approved") return ok(`${m.displayName} is already approved.`);
  await deps.admin.setStatus(userId, "approved", adminId);
  if (!deps.send || !m.email) return ok(`Approved ${m.displayName}. Email is not set up, so let them know to pay on the membership page.`);
  try {
    await deps.send({ to: m.email, ...deps.approvalEmail({ name: m.displayName }) });
    return ok(`Approved ${m.displayName} and emailed them the link to pay.`);
  } catch {
    return ok(`Approved ${m.displayName}, but the email did not send. Let them know to pay on the membership page.`);
  }
}

export async function rejectMember(deps: AdminDeps, adminId: string, userId: string): Promise<Result> {
  if (userId === adminId) return no("You can't change your own approval.");
  const m = await deps.admin.getMember(userId);
  if (!m) return no("That person was not found.");
  await deps.admin.setStatus(userId, "rejected", adminId);
  return ok(`${m.displayName} is marked not approved.`);
}

/** Free months, for sales, comps, or anyone who paid another way. Logged with who did it and why. */
export async function waiveMonths(deps: AdminDeps, adminId: string, userId: string, months: number, note: string): Promise<Result> {
  const m = await deps.admin.getMember(userId);
  if (!m) return no("That person was not found.");
  const now = (deps.now ?? (() => new Date()))();
  const existing = await deps.memberships.get(userId);
  let next;
  try { next = grantMonths(existing, userId, now, months); } catch (e) { return no((e as Error).message); }
  await deps.memberships.save(next);
  await deps.admin.logAdjustment({
    userId, adminId, kind: "grant_months", months, paidThroughBefore: existing?.paidThrough ?? null,
    paidThroughAfter: next.paidThrough, note: note.trim() || null,
  });
  return ok(`Gave ${m.displayName} ${months} free month${months > 1 ? "s" : ""}.`);
}

export async function changePaidThrough(deps: AdminDeps, adminId: string, userId: string, paidThrough: Date | null, note: string): Promise<Result> {
  if (!paidThrough) return no("Pick a date.");
  const m = await deps.admin.getMember(userId);
  if (!m) return no("That person was not found.");
  const now = (deps.now ?? (() => new Date()))();
  const existing = await deps.memberships.get(userId);
  let next;
  try { next = setPaidThrough(existing, userId, now, paidThrough); } catch (e) { return no((e as Error).message); }
  await deps.memberships.save(next);
  await deps.admin.logAdjustment({
    userId, adminId, kind: "set_paid_through", months: null, paidThroughBefore: existing?.paidThrough ?? null,
    paidThroughAfter: next.paidThrough, note: note.trim() || null,
  });
  return ok(`Updated ${m.displayName}'s paid-through date.`);
}

export async function saveSale(admin: AdminStore, input: Parameters<typeof parseSale>[0]): Promise<Result> {
  const parsed = parseSale(input);
  if (typeof parsed === "string") return no(parsed);
  await admin.saveSettings(parsed);
  return ok(parsed.salePriceCents ? "Sale saved." : "Sale removed. Membership is back to the regular price.");
}
