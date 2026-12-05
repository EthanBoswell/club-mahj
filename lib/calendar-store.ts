import { createClient } from "@supabase/supabase-js";
import { addDays, clubDate, type NewSession, type Session, type SessionKind } from "./calendar";
import { parseClubLocal } from "./time";

export interface CalendarStore {
  /** Sessions that overlap [from, to), cancelled ones included. */
  between(from: Date, to: Date): Promise<Session[]>;
  get(id: string): Promise<Session | null>;
  add(sessions: NewSession[], adminId: string): Promise<void>;
  update(id: string, fields: Partial<Omit<Session, "id">>): Promise<void>;
  /** Cancels one session, or it and every later one in its series. */
  cancel(id: string, andLater: boolean): Promise<number>;
}

type Row = {
  id: string; kind: SessionKind; title: string; starts_at: string; ends_at: string; tables: number;
  product_id: string | null; details: string | null; series_id: string | null; status: "scheduled" | "cancelled";
};

// Postgres hands back "2026-12-05T23:00:00+00:00"; the calendar compares ISO strings, so normalise to "...Z".
const iso = (s: string) => new Date(s).toISOString();
const toSession = (r: Row): Session => ({
  id: r.id, kind: r.kind, title: r.title, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), tables: r.tables,
  productId: r.product_id, details: r.details, seriesId: r.series_id, status: r.status,
});
const toRow = (s: Partial<Omit<Session, "id">>) => ({
  ...(s.kind !== undefined && { kind: s.kind }),
  ...(s.title !== undefined && { title: s.title }),
  ...(s.startsAt !== undefined && { starts_at: s.startsAt }),
  ...(s.endsAt !== undefined && { ends_at: s.endsAt }),
  ...(s.tables !== undefined && { tables: s.tables }),
  ...(s.productId !== undefined && { product_id: s.productId }),
  ...(s.details !== undefined && { details: s.details }),
  ...(s.seriesId !== undefined && { series_id: s.seriesId }),
  ...(s.status !== undefined && { status: s.status }),
});

// Service-role client. Reading the calendar is public, but writes must only follow requireAdmin().
export function getCalendarStore(): CalendarStore | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { persistSession: false } });

  const store: CalendarStore = {
    async between(from, to) {
      const { data, error } = await db.from("sessions").select()
        .lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()).order("starts_at");
      if (error) throw new Error(`calendar lookup failed: ${error.message}`);
      return ((data ?? []) as Row[]).map(toSession);
    },
    async get(id) {
      const { data, error } = await db.from("sessions").select().eq("id", id).maybeSingle();
      if (error) throw new Error(`session lookup failed: ${error.message}`);
      return data ? toSession(data as Row) : null;
    },
    async add(sessions, adminId) {
      const { error } = await db.from("sessions").insert(sessions.map((s) => ({ ...toRow(s), created_by: adminId })));
      if (error) throw new Error(`calendar save failed: ${error.message}`);
    },
    async update(id, fields) {
      const { error } = await db.from("sessions").update(toRow(fields)).eq("id", id);
      if (error) throw new Error(`session update failed: ${error.message}`);
    },
    async cancel(id, andLater) {
      const s = await store.get(id);
      if (!s) return 0;
      const q = db.from("sessions").update({ status: "cancelled" }).eq("status", "scheduled");
      const { data, error } = andLater && s.seriesId
        ? await q.eq("series_id", s.seriesId).gte("starts_at", s.startsAt).select("id")
        : await q.eq("id", id).select("id");
      if (error) throw new Error(`cancel failed: ${error.message}`);
      return data?.length ?? 0;
    },
  };
  return store;
}

// ---------- Preview mode ----------

/** A sample week for preview mode, so the calendar can be shown before Supabase is connected. */
export function demoSessions(now: Date): Session[] {
  const today = clubDate(now);
  const at = (days: number, start: string, end: string) => ({
    startsAt: parseClubLocal(`${addDays(today, days)}T${start}`)!.toISOString(),
    endsAt: parseClubLocal(`${addDays(today, days)}T${end}`)!.toISOString(),
  });
  const base = { productId: null, details: null, seriesId: null, status: "scheduled" as const };
  return [
    { ...base, id: "demo-s1", kind: "open_play", title: "Open play", tables: 3, ...at(1, "18:00", "21:00") },
    { ...base, id: "demo-s2", kind: "lesson", title: "Mahjong 101", tables: 1, productId: "mahj-101", details: "Bring a notebook. Tiles and cards provided.", ...at(2, "10:00", "11:30") },
    { ...base, id: "demo-s3", kind: "open_play", title: "Open play", tables: 3, ...at(2, "12:00", "16:00") },
    { ...base, id: "demo-s4", kind: "set_table", title: "Afternoon social", tables: 2, details: "All levels welcome.", ...at(4, "14:00", "17:00") },
    { ...base, id: "demo-s5", kind: "open_play", title: "Open play", tables: 3, ...at(5, "18:00", "21:00") },
  ];
}
