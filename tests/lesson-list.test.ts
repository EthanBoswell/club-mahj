import { describe, it, expect } from "vitest";
import { upcomingLessons } from "../lib/lesson-list";
import type { Session } from "../lib/calendar";
const start = new Date("2026-12-24T12:00:00Z");
const end = new Date("2027-02-22T12:00:00Z");
function sample(id: string, at: string, kind: Session["kind"] = "lesson", status: Session["status"] = "scheduled"): Session {
  return {id, kind, status, title:id, startsAt:at, endsAt:new Date(Date.parse(at)+3600000).toISOString(), tables:1, productId:null, details:null, seriesId:null};
}
describe("lesson-only schedule", () => {
  it("keeps future scheduled lessons only, sorted", () => {
    const lessons = upcomingLessons([
      sample("later","2027-01-03T12:00:00Z"),sample("earlier","2026-12-25T12:00:00Z"),
      sample("past","2026-12-23T12:00:00Z"),sample("cancelled","2026-12-26T12:00:00Z","lesson","cancelled"),
      sample("open","2026-12-26T12:00:00Z","open_play"),sample("table","2026-12-26T12:00:00Z","set_table"),
      sample("outside","2027-02-22T12:00:00Z")
    ],start,end);
    expect(lessons.map(s=>s.id)).toEqual(["earlier","later"]);
  });
  it("returns empty when no lessons fit",()=>expect(upcomingLessons([],start,end)).toEqual([]));
});
