import { describe, expect, it, vi } from "vitest";
import type { ContentStore, SavedMessage } from "@/lib/content-store";
import { clubInbox, submitContact, uploadFlyer } from "@/lib/content-service";

function fakeContent() {
  const saved: (SavedMessage & { userId: string | null })[] = [];
  const flyers: { meta: unknown; type: string }[] = [];
  const store: ContentStore & { saved: typeof saved; added: typeof flyers } = {
    saved, added: flyers,
    async flyers() { return []; },
    async addFlyer(meta, image) { flyers.push({ meta, type: image.type }); },
    async removeFlyer() {},
    async saveMessage(m, userId) { saved.push({ ...m, id: String(saved.length), createdAt: "now", handledAt: null, userId }); },
    async messagesSince(email) { return saved.filter((m) => m.email.toLowerCase() === email.toLowerCase()).length; },
    async messages() { return saved; },
    async setHandled() {},
  };
  return store;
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
