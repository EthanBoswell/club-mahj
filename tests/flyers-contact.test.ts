import { describe, expect, it } from "vitest";
import { CONTACT_LIMIT_PER_HOUR, contactEmail, parseContact } from "@/lib/contact";
import { MAX_FLYER_BYTES, checkFlyerImage, checkFlyerLink, currentFlyers } from "@/lib/flyers";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("flyer pictures", () => {
  it("knows JPEG, PNG and WebP by their bytes", () => {
    expect(checkFlyerImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({ ext: "jpg", type: "image/jpeg" });
    expect(checkFlyerImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toEqual({ ext: "png", type: "image/png" });
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(checkFlyerImage(webp)).toEqual({ ext: "webp", type: "image/webp" });
  });

  it("refuses other files, empty uploads and pictures over 4 MB", () => {
    expect(checkFlyerImage(new TextEncoder().encode("%PDF-1.7 hello"))).toMatch(/JPEG, PNG or WebP/);
    expect(checkFlyerImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toMatch(/JPEG, PNG or WebP/);
    expect(checkFlyerImage(new Uint8Array())).toMatch(/Choose/);
    const big = new Uint8Array(MAX_FLYER_BYTES + 1); big.set([0xff, 0xd8, 0xff]);
    expect(checkFlyerImage(big)).toMatch(/over 4 MB/);
  });

  it("accepts a site page or an https link, and nothing riskier", () => {
    expect(checkFlyerLink("")).toBeNull();
    expect(checkFlyerLink(" /calendar ")).toBe("/calendar");
    expect(checkFlyerLink("https://example.com/event")).toBe("https://example.com/event");
    for (const bad of ["javascript:alert(1)", "http://example.com", "//evil.example", "data:text/html,hi"]) {
      expect(checkFlyerLink(bad)).toEqual({ error: expect.any(String) });
    }
  });

  it("shows flyers only between their dates", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    const f = (id: string, showFrom: string | null, showUntil: string | null) => ({ id, showFrom, showUntil });
    const list = [
      f("always", null, null), f("running", "2026-12-01T00:00:00.000Z", "2026-12-20T00:00:00.000Z"),
      f("later", "2026-12-15T00:00:00.000Z", null), f("over", null, "2026-12-10T12:00:00.000Z"),
    ];
    expect(currentFlyers(list, now).map((x) => x.id)).toEqual(["always", "running"]);
  });
});

describe("contact form", () => {
  const ok = { name: " Mae ", email: "mae@example.com", message: " Do you host private parties? " };

  it("tidies a good message", () => {
    expect(parseContact(ok)).toEqual({ name: "Mae", email: "mae@example.com", message: "Do you host private parties?" });
  });

  it("treats a filled hidden field as spam", () => {
    expect(parseContact({ ...ok, website: "http://spam.example" })).toBe("spam");
  });

  it.each([
    [{ name: "" }, /name/],
    [{ email: "not-an-email" }, /email/],
    [{ message: "" }, /write a message/],
    [{ message: "x".repeat(5001) }, /5,000/],
  ])("refuses %o", (over, msg) => {
    expect(parseContact({ ...ok, ...over })).toEqual({ error: expect.stringMatching(msg) });
  });

  it("emails the club with the sender as reply-to, escaping what they typed", () => {
    const e = contactEmail({ name: "Mae", email: "mae@example.com", message: "<b>hi</b>" }, "https://club.example/admin/messages");
    expect(e.replyTo).toBe("mae@example.com");
    expect(e.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(e.text).toContain("<b>hi</b>");
    expect(CONTACT_LIMIT_PER_HOUR).toBe(3);
  });
});
