import Link from "next/link";
import Image from "next/image";
import DemoBanner from "@/components/DemoBanner";
import Flyers from "@/components/Flyers";
import GameCard from "@/components/GameCard";
import Movement from "@/components/Movement";
import { getGames } from "@/lib/data";
import { getLadderView } from "@/lib/ladder-data";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";
import { CLUB_TZ } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [games, ladder, signup] = await Promise.all([getGames(), getLadderView(), getSignupSettings()]);
  // While the admin's free membership offer runs, the card shows it; it goes back to $50 by itself when it ends.
  const freeUntil = signupOffer(signup, new Date()).freeUntil;
  const freeDay = freeUntil?.toLocaleDateString("en-US", { timeZone: CLUB_TZ, month: "long", day: "numeric" });
  const top = ladder.boards?.points.slice(0, 5) ?? [];
  const arrows = !!ladder.boards && ladder.boards.week > 1 && !!ladder.season && ladder.today <= ladder.season.endsOn;
  return (
    <>
      <DemoBanner />
      <section className="hero">
        <div className="wrap hero-grid">
          <div>
            <span className="eyebrow">Membership is open</span>
            <p className="tagline">Bringing us together, one tile at a time</p>
            <h1><span className="gold-text">Club Mahj</span></h1>
            <p className="lede">
              New to Mahjong? Ready to play? Find your next lesson, join a table, or stay in the loop with Club Mahj.
            </p>
            <div className="cta-row">
              <Link className="btn btn-primary" href="/learn">Learn to Play</Link>
              <Link className="btn btn-ghost" href="/calendar?view=open-play">Find Open Play</Link>
              <Link className="btn btn-ghost" href="/updates">Text Me About Upcoming Events</Link>
            </div>
          </div>
          <div className="hero-art">
            <Image src="/img/club-mahj-banner.jpg" alt="Club Mahj tiles, peonies and a butterfly" width={480} height={384} priority />
          </div>
        </div>
      </section>

      <div className="wrap" style={{ paddingTop: 32 }}>
        <Flyers />
      </div>

      <section className="section" id="how">
        <div className="wrap">
          <span className="eyebrow">Three ways in</span>
          <h2>Join. Invite. Compete.</h2>
          <div className="grid grid-3" style={{ marginTop: 24 }}>
            <div className="tile tile-pink">
              <span className="glyph" aria-hidden>🀄</span>
              <h3>Become a member</h3>
              <p className="muted">Create your profile with your level and favorite style so hosts know who is joining their table.</p>
              <Link href="/join">Join Club Mahj →</Link>
            </div>
            <div className="tile">
              <span className="glyph" aria-hidden>📣</span>
              <h3>Reserve a table</h3>
              <p className="muted">Members reserve one of the club's open tables for free, then send friends the invite link to join.</p>
              <Link href="/calendar">Reserve a table →</Link>
            </div>
            <div className="tile tile-gold">
              <span className="glyph" aria-hidden>🏆</span>
              <h3>Climb the ladder</h3>
              <p className="muted">Multi-week ladder seasons. Play sessions of four NMJL games with anyone, log your scores, and watch the live standings.</p>
              <Link href="/ladder">See the ladder →</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="membership" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="card" style={{ maxWidth: 640, borderColor: "var(--gold)" }}>
            <span className="badge">Club Mahj membership</span>
            {freeUntil ? (
              <>
                <h2 style={{ margin: "12px 0 0" }}>
                  <s style={{ opacity: 0.45, fontWeight: 400 }} aria-label="was $50 a month">$50/month</s>{" "}
                  <span>Free</span>
                </h2>
                <h3 className="gold-text" style={{ margin: "0 0 12px" }}>Free membership through {freeDay}</h3>
                <p style={{ marginTop: 0 }}><strong>No payment, no commitment.</strong> Sign up and grab a seat at open play right away. Nothing renews by itself.</p>
              </>
            ) : (
              <>
                <h2 style={{ margin: "12px 0 0" }}>$50/month</h2>
                <h3 className="gold-text" style={{ margin: "0 0 12px" }}>Monthly membership</h3>
              </>
            )}
            <p>Membership unlocks member pricing on Club Mahj events, faster reservations, and private member-hosted tables.</p>
            <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>Member pricing is shown clearly on every event</li>
              <li>Host a table or find member-hosted Mahjong nights</li>
              <li>Your profile keeps reservations and table details together</li>
            </ul>
            <div className="cta-row">
              {freeUntil
                ? <Link className="btn btn-primary" href="/join">Join free →</Link>
                : <Link className="btn btn-primary" href="/membership">Start membership →</Link>}
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="page-head" style={{ padding: "0 0 16px" }}>
            <div className="row">
              <div>
                <span className="eyebrow">Happening soon</span>
                <h2 style={{ margin: 0 }}>Open tables</h2>
              </div>
              <Link className="btn btn-ghost btn-sm" href="/games">All tables</Link>
            </div>
          </div>
          {games.length === 0 ? (
            <div className="card"><p className="muted" style={{ margin: 0 }}>No tables reserved yet. Members can <Link href="/calendar">reserve one from the calendar</Link>.</p></div>
          ) : (
            <div className="grid grid-3">{games.slice(0, 3).map((g) => <GameCard key={g.id} game={g} />)}</div>
          )}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap grid grid-2" style={{ alignItems: "center" }}>
          <div>
            <span className="eyebrow">Club ladder</span>
            <h2>Who is on top?</h2>
            <p className="lede">
              {ladder.season ? `${ladder.season.name}: ` : ""}set up your own tables, play four games, and log your scores. Your best sessions each week count, so every table can move you up.
            </p>
            <Link className="btn btn-gold" href="/ladder">See the standings</Link>
          </div>
          {top.length === 0 ? (
            <div className="card"><p className="muted" style={{ margin: 0 }}>{ladder.season ? "No scores yet this season. Reserve a table and be the first." : "The next ladder season is coming soon."}</p></div>
          ) : (
            <ol className="ladder">
              {top.map((r) => (
                <li key={r.userId} className="rung">
                  <span className="rank">{r.rank}</span>
                  <span className="name">{r.name}</span>
                  <span className="record">{r.total > 0 ? "+" : ""}{r.total} pts</span>
                  <span>{arrows && <Movement moved={r.moved} />}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </>
  );
}
