import Link from "next/link";
import GameCard from "@/components/GameCard";
import DemoBanner from "@/components/DemoBanner";
import { getGames } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Games() {
  const games = await getGames();
  return (
    <>
      <DemoBanner />
      <div className="wrap page-head">
        <div className="row">
          <div>
            <span className="eyebrow">Open play</span>
            <h1 style={{ margin: 0 }}><span className="gold-text">Reserved tables</span></h1>
            <p className="lede" style={{ marginTop: 10 }}>Tables members have reserved for open play. Members can take an open seat; friends join with the host's invite link.</p>
          </div>
          <Link className="btn btn-primary" href="/calendar">Reserve a table</Link>
        </div>
      </div>
      <div className="wrap" style={{ paddingBottom: 40 }}>
        {games.length === 0 ? (
          <div className="card"><p style={{ margin: 0 }} className="muted">No tables reserved right now. Members can reserve one from open play on the calendar.</p></div>
        ) : (
          <div className="grid grid-3">{games.map((g) => <GameCard key={g.id} game={g} />)}</div>
        )}
      </div>
    </>
  );
}
