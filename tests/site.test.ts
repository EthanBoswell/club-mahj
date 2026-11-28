import { afterEach, describe, expect, it, vi } from "vitest";
import { siteBase, siteOrigin } from "@/lib/site";

afterEach(() => vi.unstubAllEnvs());

describe("siteBase", () => {
  it("uses SITE_URL without a trailing slash", () => {
    vi.stubEnv("SITE_URL", "https://club.example/");
    expect(siteBase()).toBe("https://club.example");
    vi.stubEnv("SITE_URL", "https://club.example///");
    expect(siteBase()).toBe("https://club.example");
  });

  it("adds https:// when SITE_URL was saved without a scheme", () => {
    vi.stubEnv("SITE_URL", "club.example");
    expect(siteBase()).toBe("https://club.example");
    vi.stubEnv("SITE_URL", "  club.example/  ");
    expect(siteBase()).toBe("https://club.example");
  });

  it("leaves an http:// address alone, in any letter case", () => {
    vi.stubEnv("SITE_URL", "http://localhost:3000");
    expect(siteBase()).toBe("http://localhost:3000");
    vi.stubEnv("SITE_URL", "HTTPS://Club.Example");
    expect(siteBase()).toBe("HTTPS://Club.Example");
  });

  it("falls back when SITE_URL is unset or blank", () => {
    vi.stubEnv("SITE_URL", "");
    expect(siteBase("https://fallback.example/")).toBe("https://fallback.example");
    expect(siteBase()).toBe("");
    vi.stubEnv("SITE_URL", "   ");
    expect(siteBase("https://fallback.example")).toBe("https://fallback.example");
  });
});

describe("siteOrigin", () => {
  it("falls back to the address the request came in on", () => {
    vi.stubEnv("SITE_URL", "");
    expect(siteOrigin(new Request("https://preview.example/api/checkout?x=1"))).toBe("https://preview.example");
  });

  it("prefers SITE_URL over the request address", () => {
    vi.stubEnv("SITE_URL", "club.example");
    expect(siteOrigin(new Request("https://preview.example/api/checkout"))).toBe("https://club.example");
  });
});
