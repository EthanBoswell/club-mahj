import Link from "next/link";
import { notFound } from "next/navigation";
import { closeSeason, fixLadderScores, openSeason, removeLadderScores, updateSeason } from "@/app/admin/actions";
import ScoreForm from "@/components/ScoreForm";
import SeasonFields from "@/components/SeasonFields";
import { requireAdmin } from "@/lib/auth";
import { clubDate, fmtDay } from "@/lib/calendar";
import { describeGame, seasonPhase, standings, weekNumber } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage season | Club Mahj admin" };

export default async function ManageSeason({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/ladder/${id}`);
  const { msg, error } = await searchParams;
  const store = getLadderStore();
  if (!store) notFound();
  // A malformed id or a missing table would otherwise throw; treat both as "not found".
  const season = await store.getSeason(id).catch(() => null);
  if (!season) notFound();
  const sessions = await store.sessions(id);
  const today = clubDate(new Date());
  const phase = seasonPhase(season, today);
  const boards = standings(season, sessions, today);

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin/ladder" className="small">← Ladder seasons</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">{season.name}</span></h1>
        <p className="lede">
          {sessions.length} session{sessions.length === 1 ? "" : "s"} logged · {boards.points.length} player{boards.points.length === 1 ? "" : "s"} on the board ·{" "}
          <Link href={`/ladder?season=${season.id}`}>See the public standings →</Link>
        </p>
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="grid grid-2" style={{ alignItems: "start", margin: "24px 0" }}>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Dates and rules</h2>
            <form className="stack" action={updateSeason}>
              <input type="hidden" name="id" value={season.id} />
              <SeasonFields s={season} />
              <button className="btn btn-ghost" type="submit">Save changes</button>
            </form>
          </div>
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <h2 style={{ margin: 0 }}>{season.status === "closed" ? "Season closed" : "End the season"}</h2>
            {season.status === "closed" ? (
              <>
                <p className="muted small" style={{ margin: 0 }}>The standings are final and no more scores can be logged. Reopen it if a score still needs to come in.</p>
                <form action={openSeason}><input type="hidden" name="id" value={season.id} /><button className="btn btn-ghost btn-sm" type="submit">Reopen for scores</button></form>
              </>
            ) : (
              <>
                <p className="muted small" style={{ margin: 0 }}>
                  {phase === "finished"
                    ? "The last week is over. Players can still log tables they played. Close the season when every score is in to make the standings final."
                    : "Closing the season makes the standings final and stops new scores. If it is still running, it ends today."}
                </p>
                <form action={closeSeason}><input type="hidden" name="id" value={season.id} /><button className="btn btn-danger btn-sm" type="submit">Close the season</button></form>
              </>
            )}
            {boards.points[0] && (
              <p className="small" style={{ margin: 0 }}>
                Points leader: <strong>{boards.points[0].name}</strong> ({boards.points[0].total} pts)
                {boards.average[0] && <> · Best average: <strong>{boards.average[0].name}</strong> ({boards.average[0].average})</>}
              </p>
            )}
          </div>
        </div>

        <h2>Logged sessions</h2>
        {sessions.length === 0 ? <p className="muted">Nobody has logged a session yet.</p> : (
          <div style={{ display: "grid", gap: 12 }}>
            {[...sessions].reverse().map((s) => (
              <details key={s.id} className="card">
                <summary style={{ cursor: "pointer" }}>
                  <strong>{fmtDay(s.playedOn)}</strong> · Week {weekNumber(season, s.playedOn)} ·{" "}
                  {s.players.map((p, i) => `${p.name} ${s.points[i] > 0 ? "+" : ""}${s.points[i]}`).join(", ")}
                </summary>
                <ol className="small muted" style={{ paddingLeft: 20 }}>
                  {s.games.map((g, i) => <li key={i}>{describeGame(g, s.players.map((p) => p.name))}</li>)}
                </ol>
                <p className="small" style={{ margin: "0 0 12px" }}><Link href={`/games/${s.gameId}`}>Open the table →</Link></p>
                <ScoreForm action={fixLadderScores} players={s.players} games={s.games}
                  hidden={{ session_id: s.id, season_id: season.id }} submitLabel="Save corrected scores" />
                <form action={removeLadderScores} style={{ marginTop: 12 }}>
                  <input type="hidden" name="session_id" value={s.id} />
                  <input type="hidden" name="season_id" value={season.id} />
                  <button className="btn btn-danger btn-sm" type="submit">Remove from the ladder</button>
                </form>
              </details>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
