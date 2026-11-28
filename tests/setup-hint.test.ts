import { describe, expect, it } from "vitest";
import { isMissingSetup, setupMessage } from "@/lib/setup-hint";

describe("setup hints", () => {
  it("spots a table or bucket that hasn't been created", () => {
    expect(isMissingSetup(new Error("season lookup failed: Could not find the table 'public.ladder_seasons' in the schema cache"))).toBe(true);
    expect(isMissingSetup(new Error('relation "public.flyers" does not exist'))).toBe(true);
    expect(isMissingSetup(new Error("flyer upload failed: Bucket not found"))).toBe(true);
    expect(isMissingSetup(new Error("duplicate key value"))).toBe(false);
  });
  it("names the file to run", () => {
    expect(setupMessage(new Error("Bucket not found"), "content.sql")).toMatch(/Run supabase\/content\.sql/);
    expect(setupMessage(new Error("boom"), "content.sql")).toBe("Something went wrong: boom");
  });
});
