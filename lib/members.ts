import { MEMBERSHIP_PRODUCT, type Product } from "./payments/catalog";
import type { Membership } from "./payments/memberships";
import { addMonths, extendMembership, membershipState, type MembershipState } from "./payments/membership-service";

export type MemberStatus = "pending" | "approved" | "rejected";

/**
 * Where someone stands with the club. Being a member takes both an admin's approval and a paid-up
 * month (the grace days count), so an approved person who has not paid is not a member yet.
 */
export type Standing =
  | { kind: "pending" }
  | { kind: "rejected" }
  | { kind: "unpaid" }
  | Exclude<MembershipState, { kind: "none" }>;

export function memberStanding(status: MemberStatus | null | undefined, membership: Membership | null, now: Date): Standing {
  if (status === "rejected") return { kind: "rejected" };
  // No status at all means supabase/admin.sql has not been run yet, when everyone counted as approved.
  if (status === "pending") return { kind: "pending" };
  const state = membershipState(membership, now);
  return state.kind === "none" ? { kind: "unpaid" } : state;
}

/** True for an approved member with a paid-up month, the same rule as is_member() in supabase/admin.sql. */
export function isMember(standing: Standing): boolean {
  return standing.kind === "active" || standing.kind === "grace";
}

export const STANDING_LABEL: Record<Standing["kind"], string> = {
  pending: "Waiting for approval",
  rejected: "Not approved",
  unpaid: "Approved, not paid",
  active: "Member",
  grace: "Renewal due",
  expired: "Lapsed",
};

// ---------- Sale price ----------

export type ClubSettings = {
  salePriceCents: number | null;
  saleLabel: string | null;
  saleStartsAt: string | null;
  saleEndsAt: string | null;
};

export const NO_SETTINGS: ClubSettings = { salePriceCents: null, saleLabel: null, saleStartsAt: null, saleEndsAt: null };

/** The sale, if one is set and running right now. A sale with no start runs from now; with no end it runs until removed. */
export function currentSale(s: ClubSettings, now: Date): { priceCents: number; label: string | null; endsAt: Date | null } | null {
  if (!s.salePriceCents) return null;
  if (s.saleStartsAt && now < new Date(s.saleStartsAt)) return null;
  if (s.saleEndsAt && now >= new Date(s.saleEndsAt)) return null;
  return { priceCents: s.salePriceCents, label: s.saleLabel, endsAt: s.saleEndsAt ? new Date(s.saleEndsAt) : null };
}

/** The monthly membership at today's price: the sale price while a sale runs, otherwise the regular price. */
export function membershipProductAt(s: ClubSettings, now: Date): Product {
  const sale = currentSale(s, now);
  if (!sale) return MEMBERSHIP_PRODUCT;
  return { ...MEMBERSHIP_PRODUCT, priceCents: sale.priceCents, note: sale.label ? `${MEMBERSHIP_PRODUCT.note} (${sale.label})` : MEMBERSHIP_PRODUCT.note };
}

/** Checks the admin's sale form. Returns an error message, or the settings to save. */
export function parseSale(input: { price: string; label: string; starts: Date | null; ends: Date | null }): ClubSettings | string {
  const price = input.price.trim();
  if (!price) return NO_SETTINGS;
  if (!/^\d+(\.\d{1,2})?$/.test(price)) return "Enter the sale price in dollars, like 35 or 35.50.";
  const cents = Math.round(Number(price) * 100);
  if (cents <= 0) return "The sale price must be more than $0. To let someone in free, grant them free months instead.";
  if (cents >= MEMBERSHIP_PRODUCT.priceCents) return "The sale price must be less than the regular price.";
  if (input.starts && input.ends && input.ends <= input.starts) return "The sale must end after it starts.";
  return {
    salePriceCents: cents,
    saleLabel: input.label.trim() || null,
    saleStartsAt: input.starts?.toISOString() ?? null,
    saleEndsAt: input.ends?.toISOString() ?? null,
  };
}

// ---------- Fee waivers ----------

export const MAX_GRANT_MONTHS = 12;

/** Free months from an admin. They stack the same way a payment does. */
export function grantMonths(existing: Membership | null, userId: string, now: Date, months: number): Membership {
  if (!Number.isInteger(months) || months < 1 || months > MAX_GRANT_MONTHS) throw new Error(`Grant between 1 and ${MAX_GRANT_MONTHS} months.`);
  return extendMembership(existing, userId, now, months);
}

/** An admin sets the end date directly, for example for someone who already paid outside the site. */
export function setPaidThrough(existing: Membership | null, userId: string, now: Date, paidThrough: Date): Membership {
  if (paidThrough.getTime() > addMonths(now, 24).getTime()) throw new Error("Pick a date within the next two years.");
  return {
    userId,
    startedAt: existing?.startedAt ?? now.toISOString(),
    paidThrough: paidThrough.toISOString(),
    remindersEnabled: existing?.remindersEnabled ?? true,
    upcomingRemindedFor: existing?.upcomingRemindedFor ?? null,
    graceRemindedFor: existing?.graceRemindedFor ?? null,
  };
}

// ---------- Who needs to pay ----------

const TZ = "America/New_York";
/** "2026-12" for a moment, in club time. */
export function clubMonth(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" });
}

export type PaymentRow<P> = { person: P; membership: Membership | null; standing: Standing; reason: "never_paid" | "overdue" | "due" };

/**
 * The admin's monthly list: approved people whose paid month ends in the given month (club time),
 * plus, when looking at the current month, approved people who have never paid or are already overdue.
 * Sorted by the date their month ends, earliest first.
 */
export function paymentsDue<P extends { id: string; status: MemberStatus }>(
  people: P[], memberships: Map<string, Membership>, month: string, now: Date,
): PaymentRow<P>[] {
  const thisMonth = month === clubMonth(now);
  const rows: PaymentRow<P>[] = [];
  for (const person of people) {
    if (person.status !== "approved") continue;
    const m = memberships.get(person.id) ?? null;
    const standing = memberStanding(person.status, m, now);
    const ends = m ? clubMonth(new Date(m.paidThrough)) : null;
    if (!m) { if (thisMonth) rows.push({ person, membership: m, standing, reason: "never_paid" }); continue; }
    if (ends === month) rows.push({ person, membership: m, standing, reason: standing.kind === "active" ? "due" : "overdue" });
    else if (thisMonth && ends! < month && (standing.kind === "grace" || standing.kind === "expired")) rows.push({ person, membership: m, standing, reason: "overdue" });
  }
  const when = (r: PaymentRow<P>) => (r.membership ? new Date(r.membership.paidThrough).getTime() : -Infinity);
  return rows.sort((a, b) => when(a) - when(b));
}

/** The month before and after "2026-12", for the admin's month arrows. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
