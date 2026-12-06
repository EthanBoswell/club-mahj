import { createClient } from "@supabase/supabase-js";
import type { ContactMessage } from "./contact";
import type { Flyer } from "./flyers";
import type { Video } from "./videos";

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
  videos(): Promise<Video[]>;
  /** A one-time address the browser can upload this file to directly. */
  videoUploadUrl(path: string): Promise<string>;
  /** Size in bytes of an uploaded video, or null if it isn't there. */
  uploadedVideoSize(path: string): Promise<number | null>;
  addVideo(meta: { title: string; description: string | null }, path: string, adminId: string): Promise<void>;
  discardVideoFile(path: string): Promise<void>;
  removeVideo(id: string): Promise<void>;
}

type FlyerRow = { id: string; title: string; image_path: string; link_url: string | null; show_from: string | null; show_until: string | null };
type VideoRow = { id: string; title: string; description: string | null; video_path: string; created_at: string };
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
  const videoBucket = db.storage.from("videos");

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
    async videos() {
      const { data, error } = await db.from("videos").select("id, title, description, video_path, created_at").order("created_at", { ascending: false });
      if (error) throw new Error(`videos lookup failed: ${error.message}`);
      return ((data ?? []) as VideoRow[]).map((r) => ({
        id: r.id, title: r.title, description: r.description, path: r.video_path, createdAt: r.created_at,
        url: videoBucket.getPublicUrl(r.video_path).data.publicUrl,
      }));
    },
    async videoUploadUrl(path) {
      const { data, error } = await videoBucket.createSignedUploadUrl(path);
      if (error || !data) throw new Error(`video upload link failed: ${error?.message ?? "no link"}`);
      return data.signedUrl;
    },
    async uploadedVideoSize(path) {
      const { data, error } = await videoBucket.list("", { search: path, limit: 5 });
      if (error) throw new Error(`video lookup failed: ${error.message}`);
      const file = (data ?? []).find((f) => f.name === path);
      return file ? Number(file.metadata?.size ?? 0) : null;
    },
    async addVideo(meta, path, adminId) {
      const { error } = await db.from("videos").insert({ title: meta.title, description: meta.description, video_path: path, created_by: adminId });
      if (error) throw new Error(`video save failed: ${error.message}`);
    },
    async discardVideoFile(path) {
      await videoBucket.remove([path]);
    },
    async removeVideo(id) {
      const { data, error } = await db.from("videos").delete().eq("id", id).select("video_path");
      if (error) throw new Error(`video remove failed: ${error.message}`);
      const paths = ((data ?? []) as { video_path: string }[]).map((r) => r.video_path);
      if (paths.length) await videoBucket.remove(paths);
    },
  };
}
