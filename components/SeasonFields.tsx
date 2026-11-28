import { MAX_WEEKS, MIN_WEEKS, seasonWeeks, type Season } from "@/lib/ladder";

/** Name, start, length and rules of a ladder season, for the admin's new and edit forms. */
export default function SeasonFields({ s }: { s?: Season }) {
  return (
    <>
      <label>Season name<input name="name" required maxLength={60} placeholder="Winter 2027" defaultValue={s?.name} /></label>
      <div className="row-2">
        <label>Starts the week of
          <input name="starts_on" type="date" required defaultValue={s?.startsOn} />
          <span className="muted small" style={{ fontWeight: 400 }}>Seasons start on a Sunday, like the calendar.</span>
        </label>
        <label>Length
          <select name="weeks" defaultValue={String(s ? seasonWeeks(s) : 8)}>
            {Array.from({ length: MAX_WEEKS - MIN_WEEKS + 1 }, (_, i) => MIN_WEEKS + i).map((w) => <option key={w} value={w}>{w} weeks</option>)}
          </select>
        </label>
      </div>
      <div className="row-2">
        <label>Sessions that count each week
          <input name="best_per_week" type="number" min={1} max={7} required defaultValue={s?.bestPerWeek ?? 2} />
          <span className="muted small" style={{ fontWeight: 400 }}>Each player's best scores count. They can play more.</span>
        </label>
        <label>Sessions to make the average board
          <input name="min_for_average" type="number" min={1} max={50} required defaultValue={s?.minForAverage ?? 3} />
        </label>
      </div>
    </>
  );
}
