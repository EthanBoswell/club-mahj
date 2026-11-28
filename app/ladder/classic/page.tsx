import Link from "next/link";
import { getChallenges, getLadder } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Challenge ladder archive | Club Mahj" };

// The old challenge ladder, kept so nobody's record disappears. It is read-only: the database
// functions that changed it are switched off in supabase/ladder-seasons.sql.
export default async function ClassicLadder() {
  const [ladder, challenges] = await Promise.all([getLadder(), getChallenges()]);
  const results = challenges.filter((c) => c.status === "completed").slice(0, 10);

  return (
    <>
      <div className="wrap page-head">
        <Link href="/ladder" className="small">← Ladder seasons</Link>
        <span className="eyebrow" style={{ display: "block", marginTop: 12 }}>Archive</span>
        <h1 style={{ margin: 0 }}><span className="gold-text">Challenge ladder</span></h1>
        <p className="lede" style={{ marginTop: 10 }}>
          The club's first ladder, where players challenged up to 3 spots above them. It has been replaced by ladder seasons, and these are its final standings.
        </p>
      </div>
      <div className="wrap ladder-layout">
        {ladder.length === 0 ? (
          <div className="card"><p className="muted" style={{ margin: 0 }}>Nobody played on the challenge ladder.</p></div>
        ) : (
          <ol className="ladder">
            {ladder.map((r) => (
              <li key={r.user_id} className="rung">
                <span className="rank">{r.rank}</span>
                <span className="name">{r.name}</span>
                <span className="record">{r.wins}W · {r.losses}L</span>
              </li>
            ))}
          </ol>
        )}
        {results.length > 0 && (
          <aside className="tile">
            <h3>Last results</h3>
            <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
              {results.map((c) => (
                <li key={c.id}>{c.winner_id === c.challenger_id ? c.challenger_name : c.challenged_name} beat {c.winner_id === c.challenger_id ? c.challenged_name : c.challenger_name}</li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </>
  );
}
