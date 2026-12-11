import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { NO_SETTINGS, type ClubSettings, type MemberStatus } from "@/lib/members";
import { CLOSED_SIGNUP, type SignupSettings } from "@/lib/signup";

export type MemberRecord = {
  id: string;
  displayName: string;
  email: string | null;
  city: string | null;
  status: MemberStatus;
  isAdmin: boolean;
  joinedAt: string;
};

export type Adjustment = {
  userId: string;
  adminId: string;
  kind: "grant_months" | "set_paid_through";
  months: number | null;
  paidThroughBefore: string | null;
  paidThroughAfter: string;
  note: string | null;
};

export interface AdminStore {
  listMembers(): Promise<MemberRecord[]>;
  getMember(id: string): Promise<MemberRecord | null>;
  setStatus(id: string, status: MemberStatus, adminId: string): Promise<void>;
  logAdjustment(a: Adjustment): Promise<void>;
  getSettings(): Promise<ClubSettings>;
  saveSettings(s: ClubSettings): Promise<void>;
}

type ProfileRow = { id: string; display_name: string; city: string | null; member_status: MemberStatus; is_admin: boolean; created_at: string };
type SettingsRow = { sale_price_cents: number | null; sale_label: string | null; sale_starts_at: string | null; sale_ends_at: string | null };

const toSettings = (r: SettingsRow | null): ClubSettings =>
  r ? { salePriceCents: r.sale_price_cents, saleLabel: r.sale_label, saleStartsAt: r.sale_starts_at, saleEndsAt: r.sale_ends_at } : NO_SETTINGS;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

// Service-role client: bypasses row-level security. Only call this after requireAdmin() has passed.
export function getAdminStore(): AdminStore | null {
  const db = serviceClient();
  if (!db) return null;

  const emails = async (): Promise<Map<string, string>> => {
    const map = new Map<string, string>();
    for (let page = 1; page < 50; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(`user list failed: ${error.message}`);
      for (const u of data.users) if (u.email) map.set(u.id, u.email);
      if (data.users.length < 1000) break;
    }
    return map;
  };
  const toRecord = (r: ProfileRow, email: string | null): MemberRecord => ({
    id: r.id, displayName: r.display_name, email, city: r.city, status: r.member_status, isAdmin: r.is_admin, joinedAt: r.created_at,
  });
  const COLS = "id, display_name, city, member_status, is_admin, created_at";

  return {
    async listMembers() {
      const [{ data, error }, mail] = await Promise.all([
        db.from("profiles").select(COLS).order("created_at", { ascending: false }),
        emails(),
      ]);
      if (error) throw new Error(`profiles list failed: ${error.message}`);
      return ((data ?? []) as ProfileRow[]).map((r) => toRecord(r, mail.get(r.id) ?? null));
    },
    async getMember(id) {
      const { data, error } = await db.from("profiles").select(COLS).eq("id", id).maybeSingle();
      if (error) throw new Error(`profile lookup failed: ${error.message}`);
      if (!data) return null;
      const { data: u } = await db.auth.admin.getUserById(id);
      return toRecord(data as ProfileRow, u?.user?.email ?? null);
    },
    async setStatus(id, status, adminId) {
      const approved = status === "approved";
      const { error } = await db.from("profiles").update({
        member_status: status,
        approved_at: approved ? new Date().toISOString() : null,
        approved_by: approved ? adminId : null,
      }).eq("id", id);
      if (error) throw new Error(`status update failed: ${error.message}`);
    },
    async logAdjustment(a) {
      const { error } = await db.from("membership_adjustments").insert({
        user_id: a.userId, admin_id: a.adminId, kind: a.kind, months: a.months,
        paid_through_before: a.paidThroughBefore, paid_through_after: a.paidThroughAfter, note: a.note,
      });
      if (error) throw new Error(`adjustment log failed: ${error.message}`);
    },
    getSettings: () => readSettings(db),
    async saveSettings(s) {
      const { error } = await db.from("club_settings").upsert({
        id: true, sale_price_cents: s.salePriceCents, sale_label: s.saleLabel,
        sale_starts_at: s.saleStartsAt, sale_ends_at: s.saleEndsAt, updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(`settings save failed: ${error.message}`);
    },
  };
}

async function readSettings(db: NonNullable<ReturnType<typeof serviceClient>>): Promise<ClubSettings> {
  const { data, error } = await db.from("club_settings").select("sale_price_cents, sale_label, sale_starts_at, sale_ends_at").maybeSingle();
  if (error) throw new Error(`settings lookup failed: ${error.message}`);
  return toSettings(data as SettingsRow | null);
}

/** Club settings for anyone (the sale price is public). No settings when the database is not set up. */
export async function getClubSettings(): Promise<ClubSettings> {
  const db = serviceClient();
  return db ? readSettings(db) : NO_SETTINGS;
}

// ---------- Open sign-up (supabase/open-signup.sql) ----------

/** The admin's sign-up switches. Before open-signup.sql is run the columns are missing: approval as before. */
export const getSignupSettings = cache(async function getSignupSettings(): Promise<SignupSettings> {
  const db = serviceClient();
  if (!db) return CLOSED_SIGNUP;
  const { data, error } = await db.from("club_settings").select("auto_approve, free_membership_until").maybeSingle();
  if (error || !data) return CLOSED_SIGNUP;
  const r = data as { auto_approve: boolean | null; free_membership_until: string | null };
  return { autoApprove: !!r.auto_approve, freeMembershipUntil: r.free_membership_until };
});

/** Service-role write. Only call this after requireAdmin() has passed. */
export async function saveSignupSettings(s: SignupSettings): Promise<void> {
  const db = serviceClient();
  if (!db) throw new Error("Add SUPABASE_SERVICE_ROLE_KEY to turn on admin changes.");
  const { error } = await db.from("club_settings").upsert({
    id: true, auto_approve: s.autoApprove, free_membership_until: s.freeMembershipUntil, updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`sign-up settings save failed: ${error.message}`);
}
