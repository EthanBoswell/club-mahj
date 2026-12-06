import { describe, expect, it, vi } from "vitest";
import type { ContentStore, SavedMessage } from "@/lib/content-store";
import { clubInbox, prepareVideoUpload, saveVideo, submitContact, uploadFlyer } from "@/lib/content-service";
import { checkVideoFile, isVideoPath, maxVideoMb } from "@/lib/videos";

function fakeContent() {
  const saved: (SavedMessage & { userId: string | null })[] = [];
  const flyers: { meta: unknown; type: string }[] = [];
  const uploaded: Record<string, number> = {};
  const addedVideos: { title: string; description: string | null; path: string }[] = [];
  const discarded: string[] = [];
  const store: ContentStore & { saved: typeof saved; added: typeof flyers } = {
    saved, added: flyers,
    async flyers() { return []; },
    async addFlyer(meta, image) { flyers.push({ meta, type: image.type }); },
    async removeFlyer() {},
    async saveMessage(m, userId) { saved.push({ ...m, id: String(saved.length), createdAt: "now", handledAt: null, userId }); },
    async messagesSince(email) { return saved.filter((m) => m.email.toLowerCase() === email.toLowerCase()).length; },
    async messages() { return saved; },
    async setHandled() {},
    async videos() { return []; },
    async videoUploadUrl(path) { return `https://store.example/upload/${path}?token=t`; },
    async uploadedVideoSize(path) { return path in uploaded ? uploaded[path] : null; },
    async addVideo(meta, path) { addedVideos.push({ ...meta, path }); },
    async discardVideoFile(path) { discarded.push(path); },
    async removeVideo() {},
  };
  return Object.assign(store, { uploaded, addedVideos, discarded });
}

const form = { name: "Mae", email: "mae@example.com", message: "Hello there" };

describe("contact form", () => {
  it("saves the message and emails the club", async () => {
    const store = fakeContent();
    const send = vi.fn().mockResolvedValue(undefined);
    const r = await submitContact({ store, send, inbox: "club@example.com", adminUrl: "https://c/admin/messages" }, form, "u1");
    expect(r.ok).toBe(true);
    expect(store.saved).toEqual([expect.objectContaining({ name: "Mae", userId: "u1" })]);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "club@example.com", replyTo: "mae@example.com" }));
  });

  it("thanks spam bots without saving or emailing", async () => {
    const store = fakeContent();
    const send = vi.fn();
    expect((await submitContact({ store, send, inbox: "c@x", adminUrl: "" }, { ...form, website: "x" }, null)).ok).toBe(true);
    expect(store.saved).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("limits each address to 3 an hour", async () => {
    const store = fakeContent();
    const deps = { store, inbox: null, adminUrl: "" };
    for (let i = 0; i < 3; i++) expect((await submitContact(deps, form, null)).ok).toBe(true);
    const fourth = await submitContact(deps, { ...form, email: "MAE@example.com" }, null);
    expect(fourth).toEqual({ ok: false, message: expect.stringMatching(/this hour/) });
    expect(store.saved).toHaveLength(3);
  });

  it("keeps the message when the email fails", async () => {
    const store = fakeContent();
    const r = await submitContact({ store, send: vi.fn().mockRejectedValue(new Error("smtp")), inbox: "c@x", adminUrl: "" }, form, null);
    expect(r.ok).toBe(true);
    expect(store.saved).toHaveLength(1);
  });

  it("sends to CONTACT_EMAIL, or the address inside EMAIL_FROM", () => {
    expect(clubInbox({ CONTACT_EMAIL: "hi@club.com", EMAIL_FROM: "x@y" })).toBe("hi@club.com");
    expect(clubInbox({ EMAIL_FROM: "Club Mahj <hello@club.com>" })).toBe("hello@club.com");
    expect(clubInbox({})).toBeNull();
  });
});

describe("flyer upload", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

  it("stores a good flyer with its detected type", async () => {
    const store = fakeContent();
    const r = await uploadFlyer(store, "admin", { title: "Holiday party", link: "/calendar", bytes: jpeg, showFrom: null, showUntil: null });
    expect(r.ok).toBe(true);
    expect(store.added).toEqual([{ meta: { title: "Holiday party", linkUrl: "/calendar", showFrom: null, showUntil: null }, type: "image/jpeg" }]);
  });

  it("refuses a missing title, a bad link, bad dates or a non-picture", async () => {
    const store = fakeContent();
    const base = { title: "x", link: "", bytes: jpeg, showFrom: null, showUntil: null };
    expect((await uploadFlyer(store, "a", { ...base, title: " " })).ok).toBe(false);
    expect((await uploadFlyer(store, "a", { ...base, link: "javascript:alert(1)" })).ok).toBe(false);
    expect((await uploadFlyer(store, "a", { ...base, showFrom: new Date("2026-12-10"), showUntil: new Date("2026-12-01") })).ok).toBe(false);
    expect((await uploadFlyer(store, "a", { ...base, bytes: new TextEncoder().encode("not a picture") })).ok).toBe(false);
    expect(store.added).toHaveLength(0);
  });
});

describe("videos", () => {
  const MB = 1024 * 1024;
  const path = "0b5e8c1a-1111-4222-8333-944445555666.mp4";

  it("takes MP4, MOV and WebM by the file name, under the size limit", () => {
    expect(checkVideoFile({ name: "Lesson.MOV", size: 10 * MB }, 50)).toEqual({ ext: "mov", type: "video/quicktime" });
    expect(checkVideoFile({ name: "a.m4v", size: 1 }, 50)).toEqual({ ext: "mp4", type: "video/mp4" });
    expect(checkVideoFile({ name: "a.webm", size: 1 }, 50)).toEqual({ ext: "webm", type: "video/webm" });
    expect(checkVideoFile({ name: "a.avi", size: 1 }, 50)).toMatch(/MP4, MOV or WebM/);
    expect(checkVideoFile({ name: "a.mp4", size: 51 * MB }, 50)).toMatch(/limit is 50 MB/);
    expect(checkVideoFile({ name: "a.mp4", size: 0 }, 50)).toMatch(/Choose/);
  });

  it("reads VIDEO_MAX_MB, defaulting to the Free plan's 50 MB", () => {
    expect(maxVideoMb({})).toBe(50);
    expect(maxVideoMb({ VIDEO_MAX_MB: "500" })).toBe(500);
    expect(maxVideoMb({ VIDEO_MAX_MB: "lots" })).toBe(50);
  });

  it("hands out an upload address for a server-made file name", async () => {
    const r = await prepareVideoUpload(fakeContent(), { name: "clip.mp4", size: MB }, 50);
    expect(r).toEqual({ ok: true, path: expect.stringMatching(/\.mp4$/), uploadUrl: expect.stringContaining("token="), type: "video/mp4" });
    if (r.ok) expect(isVideoPath(r.path)).toBe(true);
    expect((await prepareVideoUpload(fakeContent(), { name: "x.exe", size: 1 }, 50)).ok).toBe(false);
  });

  it("saves the video only once its file has arrived", async () => {
    const store = fakeContent();
    expect(await saveVideo(store, "a1", { path, title: "Tips", description: "" }, 50)).toEqual({ ok: false, message: expect.stringMatching(/didn't finish/) });
    store.uploaded[path] = 5 * MB;
    expect(await saveVideo(store, "a1", { path, title: " Tips ", description: " Hi " }, 50)).toEqual({ ok: true, message: "Video added." });
    expect(store.addedVideos).toEqual([{ title: "Tips", description: "Hi", path }]);
  });

  it("refuses file names the server didn't make, and cleans up bad uploads", async () => {
    const store = fakeContent();
    for (const bad of ["../flyers/x.jpg", "other.mp4", `${path}/x`]) {
      expect((await saveVideo(store, "a1", { path: bad, title: "T", description: "" }, 50)).ok).toBe(false);
    }
    expect(store.discarded).toEqual([]);
    expect((await saveVideo(store, "a1", { path, title: "  ", description: "" }, 50)).ok).toBe(false);
    store.uploaded[path] = 60 * MB;
    expect((await saveVideo(store, "a1", { path, title: "T", description: "" }, 50)).ok).toBe(false);
    expect(store.discarded).toEqual([path, path]);
    expect(store.addedVideos).toEqual([]);
  });
});
