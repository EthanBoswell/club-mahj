import Link from "next/link";
import DemoBanner from "@/components/DemoBanner";
import Movement from "@/components/Movement";
import { fmtDay } from "@/lib/calendar";
import { getUser } from "@/lib/data";
import { playerWeeks, seasonPhase, type Season, type Standing } from "@/lib/ladder";
import { getLadderView } from "@/lib/ladder-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ladder | Club Mahj" };

const PHASE_LABEL = { upcoming: "Starts soon", live: "In play", finished: "Final scores coming in", closed: "Final" } as const;
const longDay = (ymd: string) => fmtDay(ymd, { month: "long", day: "numeric", year: "numeric" });
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;

function Board({ rows, me, value, empty, showMoves }: {
  rows: Standing[]; me?: string; value: (r: Standing) => string; empty: string; showMoves: boolean;
}) {
  if (rows.length === 0) return <div className="card"><p className="muted" style={{ margin: 0 }}>{empty}</p></div>;
  return (
    <ol className="ladder board">
      {rows.map((r) => (
        <li key={r.userId} className={r.userId === me ? "rung me" : "rung"}>
          <span className="rank">{r.rank}</span>
          <span className="name">
            {r.name}{r.userId === me && <span className="badge badge-pink" style={{ marginLeft: 8 }}>You</span>}
            <span className="muted small" style={{ display: "block", fontWeight: 400 }}>{r.sessions} session{r.sessions === 1 ? "" : "s"}</span>
          </span>
          <span className="record">{value(r)}</span>
          {showMoves && <span className="actions"><Movement moved={r.moved} /></span>}
        </li>
      ))}
    </ol>
  );
}

function SeasonLinks({ seasons, current }: { seasons: Season[]; current: Season | null }) {
  const others = seasons.filter((s) => s.id !== current?.id);
  if (others.length === 0) return null;
  return (
    <div className="tile">
      <h3>Other seasons</h3>
      <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
        {others.map((s) => (
          <li key={s.id}><Link href={`/ladder?season=${s.id}`}>{s.name}</Link> <span className="muted">· {fmtDay(s.startsOn, { month: "short", year: "numeric" })}</span></li>
        ))}
      </ul>
    </div>
  );
}

export default async function Ladder({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const { season: seasonId } = await searchParams;
  const [view, user] = await Promise.all([getLadderView(seasonId), getUser()]);
  const { season, boards, sessions, seasons, today } = view;
  const phase = season ? seasonPhase(season, today) : null;
  const showMoves = phase === "live" && !!boards && boards.week > 1;
  const mine = user && season ? playerWeeks(season, sessions, user.id) : [];
  const myRow = user ? boards?.points.find((r) => r.userId === user.id) : undefined;

  return (
    <>
      <DemoBanner />
      <div className="wrap page-head">
        <span className="eyebrow">Club ladder</span>
        <h1 style={{ margin: 0 }}><span className="gold-text">{season ? season.name : "Ladder seasons"}</span></h1>
        {season && boards && phase ? (
          <>
            <p className="lede" style={{ marginTop: 10 }}>
              {longDay(season.startsOn)} to {longDay(season.endsOn)}
              {phase === "live" && ` · Week ${boards.week} of ${boards.weeks}`}
            </p>
            <div className="badges"><span className={phase === "live" ? "badge badge-jade" : "badge"}>{PHASE_LABEL[phase]}</span></div>
          </>
        ) : (
          <p className="lede" style={{ marginTop: 10 }}>The next season hasn't been announced yet. Check the club calendar and flyers for dates.</p>
        )}
      </div>

      <div className="wrap ladder-layout">
        <div style={{ display: "grid", gap: 28 }}>
          {season && boards && (
            <>
              <div>
                <h2 style={{ marginTop: 0 }}>Points leaders</h2>
                <p className="muted small">Each player's best {season.bestPerWeek === 1 ? "session" : `${season.bestPerWeek} sessions`} every week, added up.{showMoves && " Arrows show places moved since the week began."}</p>
                <Board rows={boards.points} me={user?.id} value={(r) => `${signed(r.total)} pts`} showMoves={showMoves}
                  empty={phase === "upcoming" ? `The season starts ${longDay(season.startsOn)}. Reserve a table and get your four ready.` : "No scores yet. Be the first table to log a session."} />
              </div>
              <div>
                <h2>Best average</h2>
                <p className="muted small">Average points per session, for everyone who has played at least {season.minForAverage} session{season.minForAverage === 1 ? "" : "s"}.</p>
                <Board rows={boards.average} me={user?.id} value={(r) => `${signed(r.average)} avg`} showMoves={showMoves}
                  empty={`Nobody has played ${season.minForAverage} sessions yet.`} />
              </div>
            </>
          )}
        </div>

        <aside className="challenge-list">
          {myRow && season && (
            <div className="tile tile-pink">
              <h3>Your season</h3>
              <p style={{ margin: "0 0 8px" }}>Rank <strong>#{myRow.rank}</strong> · {signed(myRow.total)} pts · {signed(myRow.average)} avg</p>
              <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
                {mine.map((w) => (
                  <li key={w.week}>
                    Week {w.week}:{" "}
                    {w.sessions.map((s, i) => (
                      <span key={i} className={s.counted ? undefined : "muted"} title={s.counted ? "Counts this week" : "Not one of your best this week"}>
                        {i > 0 && ", "}<Link href={`/games/${s.gameId}`}>{signed(s.points)}</Link>{s.counted ? "" : " (not counted)"}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="tile tile-gold">
            <h3>How a season works</h3>
            <ol className="small muted" style={{ paddingLeft: 18, margin: 0 }}>
              <li>Reserve a table on the <Link href="/calendar">club calendar</Link> and invite three players.</li>
              <li>Play a session of 4 games on the current NMJL card.</li>
              <li>One of you logs who won each game on the table's page. The site works out the points.</li>
              <li>Your best {season?.bestPerWeek ?? 2} sessions each week count. Play as often as you like.</li>
              <li>At the end of the season, prizes go to the most points and the best average.</li>
            </ol>
          </div>
          <div className="tile">
            <h3>How points work</h3>
            <p className="small muted" style={{ margin: 0 }}>
              The winner collects the hand's value from each player. Whoever threw the winning tile pays double. A self-drawn hand is paid double by everyone, and a jokerless hand doubles it all. A wall game scores nothing.
            </p>
          </div>
          <SeasonLinks seasons={seasons} current={season} />
          <p className="small muted" style={{ margin: 0 }}>Looking for the old challenge ladder? <Link href="/ladder/classic">See its final standings</Link>.</p>
        </aside>
      </div>
    </>
  );
}
