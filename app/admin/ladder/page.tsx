import Link from "next/link";
import { addSeason } from "@/app/admin/actions";
import SeasonFields from "@/components/SeasonFields";
import { requireAdmin } from "@/lib/auth";
import { addDays, clubDate, fmtDay, weekStart } from "@/lib/calendar";
import { seasonPhase, seasonWeeks } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";
import { setupMessage } from "@/lib/setup-hint";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ladder seasons | Club Mahj admin" };

const PHASE = { upcoming: "Upcoming", live: "In play", finished: "Ended, still open for late scores", closed: "Closed" } as const;

export default async function AdminLadder({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  await requireAdmin("/admin/ladder");
  const { msg, error } = await searchParams;
  const store = getLadderStore();
  let setupError: string | null = null;
  const seasons = store ? await store.seasons().catch((e) => { setupError = setupMessage(e, "ladder-seasons.sql"); return []; }) : [];
  const today = clubDate(new Date());
  const lastEnd = seasons[0]?.endsOn;
  const nextStart = lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : addDays(weekStart(today), 7);

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Ladder seasons</span></h1>
        <p className="lede">Set when each season starts and ends, and fix any scores that were logged wrong. Standings are worked out from the scores, so a fix moves everyone straight away.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings, and run supabase/ladder-seasons.sql, to turn on ladder seasons.</p>}
        {setupError && <p className="notice notice-error" role="alert">{setupError}</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="table-wrap card" style={{ margin: "24px 0" }}>
          {seasons.length === 0 ? <p className="muted" style={{ margin: 0 }}>No seasons yet. Set up the first one below.</p> : (
            <table className="data-table">
              <thead><tr><th>Season</th><th>Dates</th><th>Weeks</th><th>Rules</th><th>Status</th><th /></tr></thead>
              <tbody>
                {seasons.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong></td>
                    <td>{fmtDay(s.startsOn)} – {fmtDay(s.endsOn, { month: "short", day: "numeric", year: "numeric" })}</td>
                    <td>{seasonWeeks(s)}</td>
                    <td className="small">Best {s.bestPerWeek} a week · {s.minForAverage} for average</td>
                    <td><span className="badge">{PHASE[seasonPhase(s, today)]}</span></td>
                    <td><Link href={`/admin/ladder/${s.id}`}>Manage →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {store && !setupError && (
          <div className="card narrow" style={{ marginLeft: 0 }}>
            <h2 style={{ marginTop: 0 }}>New season</h2>
            <form className="stack" action={addSeason}>
              <SeasonFields s={{ id: "", name: "", startsOn: weekStart(addDays(nextStart, 6)), endsOn: addDays(weekStart(addDays(nextStart, 6)), 55), bestPerWeek: 2, minForAverage: 3, status: "active" }} />
              <button className="btn btn-primary" type="submit">Create season</button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
