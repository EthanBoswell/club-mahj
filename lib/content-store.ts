import { createClient } from "@supabase/supabase-js";
import type { ContactMessage } from "./contact";
import type { Flyer } from "./flyers";

export type NewFlyer = { title: string; linkUrl: string | null; showFrom: string | null; showUntil: string | null };
export type SavedMessage = ContactMessage & { id: string; createdAt: string; handledAt: string | null };

export interface ContentStore {
  flyers(): Promise<Flyer[]>;
  addFlyer(meta: NewFlyer, image: { bytes: Uint8Array; type: string; ext: string }, adminId: string): Promise<void>;
  removeFlyer(id: string): Promise<void>;
  saveMessage(m: ContactMessage, userId: string | null): Promise<void>;
  /** How many messages this address sent since `since`. */
  messagesSince(email: string, since: Date): Promise<number>;
  messages(): Promise<SavedMessage[]>;
  setHandled(id: string, handled: boolean): Promise<void>;
}

type FlyerRow = { id: string; title: string; image_path: string; link_url: string | null; show_from: string | null; show_until: string | null };
type MessageRow = { id: string; name: string; email: string; message: string; created_at: string; handled_at: string | null };
const iso = (s: string | null) => (s ? new Date(s).toISOString() : null);

// Service-role client: reading flyers is public, but every write must follow requireAdmin(),
// except saving a contact message, which the contact route checks and rate-limits first.
export function getContentStore(): ContentStore | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { persistSession: false } });
  const bucket = db.storage.from("flyers");

  return {
    async flyers() {
      const { data, error } = await db.from("flyers").select().order("created_at", { ascending: false });
      if (error) throw new Error(`flyers lookup failed: ${error.message}`);
      return ((data ?? []) as FlyerRow[]).map((r) => ({
        id: r.id, title: r.title, imagePath: r.image_path, imageUrl: bucket.getPublicUrl(r.image_path).data.publicUrl,
        linkUrl: r.link_url, showFrom: iso(r.show_from), showUntil: iso(r.show_until),
      }));
    },
    async addFlyer(meta, image, adminId) {
      const path = `${crypto.randomUUID()}.${image.ext}`;
      const up = await bucket.upload(path, image.bytes, { contentType: image.type, upsert: false, cacheControl: "31536000" });
      if (up.error) throw new Error(`flyer upload failed: ${up.error.message}`);
      const { error } = await db.from("flyers").insert({
        title: meta.title, image_path: path, link_url: meta.linkUrl, show_from: meta.showFrom, show_until: meta.showUntil, created_by: adminId,
      });
      if (error) {
        await bucket.remove([path]);
        throw new Error(`flyer save failed: ${error.message}`);
      }
    },
    async removeFlyer(id) {
      const { data, error } = await db.from("flyers").delete().eq("id", id).select("image_path");
      if (error) throw new Error(`flyer remove failed: ${error.message}`);
      const paths = ((data ?? []) as { image_path: string }[]).map((r) => r.image_path);
      if (paths.length) await bucket.remove(paths);
    },
    async saveMessage(m, userId) {
      const { error } = await db.from("contact_messages").insert({ name: m.name, email: m.email, message: m.message, user_id: userId });
      if (error) throw new Error(`message save failed: ${error.message}`);
    },
    async messagesSince(email, since) {
      const { count, error } = await db.from("contact_messages").select("id", { count: "exact", head: true })
        .ilike("email", email.replace(/[%_\\]/g, "\\$&")).gte("created_at", since.toISOString());
      if (error) throw new Error(`message count failed: ${error.message}`);
      return count ?? 0;
    },
    async messages() {
      const { data, error } = await db.from("contact_messages").select("id, name, email, message, created_at, handled_at")
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(`messages lookup failed: ${error.message}`);
      return ((data ?? []) as MessageRow[]).map((r) => ({ id: r.id, name: r.name, email: r.email, message: r.message, createdAt: r.created_at, handledAt: r.handled_at }));
    },
    async setHandled(id, handled) {
      const { error } = await db.from("contact_messages").update({ handled_at: handled ? new Date().toISOString() : null }).eq("id", id);
      if (error) throw new Error(`message update failed: ${error.message}`);
    },
  };
}
