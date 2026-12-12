import { createClient } from "@supabase/supabase-js";
import { DEFAULT_DROP_IN_FEE_CENTS, type RequestStatus } from "./table-requests";

// Service-role client: bypasses row-level security. Server-only. Callers check who is asking first.
function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export type RequestRecord = { id: string; gameId: string; userId: string; status: RequestStatus; feeCents: number | null };

export interface TableRequestStore {
  /** The admin's drop-in fee in cents. */
  dropInFee(): Promise<number>;
  saveDropInFee(cents: number): Promise<void>;
  getRequest(id: string): Promise<RequestRecord | null>;
  /** Seats the person once their drop-in fee is paid. "paid" means the table was gone or full. */
  seatPaid(requestId: string): Promise<"seated" | "paid">;
  /** Name and email for a notification. */
  contact(userId: string): Promise<{ email: string; name: string } | null>;
  /**
   * The table's invite token. Server-only: "Take a seat" uses it to seat people straight away through
   * the same database function as the invite link, so nobody waits for the host to accept.
   */
  inviteToken(gameId: string): Promise<string | null>;
}

export function getTableRequestStore(): TableRequestStore | null {
  const db = serviceClient();
  if (!db) return null;
  return {
    async dropInFee() {
      const { data, error } = await db.from("club_settings").select("drop_in_fee_cents").maybeSingle();
      // Before supabase/table-requests.sql has been run the column is missing: use the default.
      if (error || !data) return DEFAULT_DROP_IN_FEE_CENTS;
      return (data as { drop_in_fee_cents: number }).drop_in_fee_cents ?? DEFAULT_DROP_IN_FEE_CENTS;
    },
    async saveDropInFee(cents) {
      const { error } = await db.from("club_settings").upsert({ id: true, drop_in_fee_cents: cents, updated_at: new Date().toISOString() });
      if (error) throw new Error(`drop-in fee save failed: ${error.message}`);
    },
    async getRequest(id) {
      const { data, error } = await db.from("table_requests").select("id, game_id, user_id, status, fee_cents").eq("id", id).maybeSingle();
      if (error) throw new Error(`request lookup failed: ${error.message}`);
      if (!data) return null;
      const r = data as { id: string; game_id: string; user_id: string; status: RequestStatus; fee_cents: number | null };
      return { id: r.id, gameId: r.game_id, userId: r.user_id, status: r.status, feeCents: r.fee_cents };
    },
    async seatPaid(requestId) {
      const { data, error } = await db.rpc("seat_paid_request", { r: requestId });
      if (error) throw new Error(`seating failed: ${error.message}`);
      return data === "seated" ? "seated" : "paid";
    },
    async contact(userId) {
      const [{ data: p }, { data: u }] = await Promise.all([
        db.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
        db.auth.admin.getUserById(userId),
      ]);
      const mail = u?.user?.email;
      return mail ? { email: mail, name: (p as { display_name: string } | null)?.display_name ?? "" } : null;
    },
    async inviteToken(gameId) {
      const { data, error } = await db.from("games").select("invite_token").eq("id", gameId).maybeSingle();
      if (error) console.error("invite token lookup failed:", error.message);
      return (data as { invite_token: string | null } | null)?.invite_token ?? null;
    },
  };
}
