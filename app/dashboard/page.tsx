import Link from "next/link";
import { redirect } from "next/navigation";
import { updateProfile } from "@/app/actions";
import Movement from "@/components/Movement";
import { getGames, getMyCredits, getUser } from "@/lib/data";
import { formatPrice } from "@/lib/payments/catalog";
import { getLadderView } from "@/lib/ladder-data";
import { fmtWhen } from "@/components/GameCard";
import { STANDING_LABEL, memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { error, saved } = await searchParams;
  const user = await getUser();
  if (!user) redirect("/signin?returnTo=/dashboard");
  const [games, ladder, credits] = await Promise.all([getGames(), getLadderView(), getMyCredits(user.id)]);
  const p = user.profile;
  const store = getMembershipStore();
  const standing = memberStanding(p?.member_status, store ? await store.get(user.id) : null, new Date());
  const nudge: Partial<Record<typeof standing.kind, string>> = {
    pending: "Your application is waiting for approval. We will email you when it's approved.",
    unpaid: "You're approved. Pay for your first month to start your membership.",
    grace: "Your month has ended. Renew to keep your membership.",
    expired: "Your membership has lapsed. Renew any time.",
  };
  // Tables they sit at, and tables they host (hosts aren't seated automatically).
  const myGames = games.filter((g) => g.host_id === user.id || g.players.some((pl) => pl.user_id === user.id));
  const mine = ladder.boards?.points.find((r) => r.userId === user.id);

  return (
    <section className="section">
      <div className="wrap">
        <span className="eyebrow">Member home</span>
        <h1><span className="gold-text">Hi, {p?.display_name ?? "member"}</span></h1>
        <p className="badges"><span className="badge badge-jade">{STANDING_LABEL[standing.kind]}</span></p>
        {nudge[standing.kind] && (
          <p className="notice notice-info">{nudge[standing.kind]} <Link href="/membership">Membership →</Link></p>
        )}
        {credits.length > 0 && (
          <p className="notice notice-info">
            You have {credits.length === 1 ? "a seat credit" : `${credits.length} seat credits`} ({credits.map((c) => formatPrice(c.amountCents)).join(", ")}) from
            seats you gave up. {credits.length === 1 ? "It's" : "Each one is"} used for your next drop-in seat instead of paying. <Link href="/calendar">Find a table →</Link>
          </p>
        )}
        <div className="grid grid-3" style={{ margin: "24px 0" }}>
          <div className="tile tile-gold">
            <h3>Ladder</h3>
            {mine ? (
              <p>Rank <strong>#{mine.rank}</strong> of {ladder.boards!.points.length} · {mine.total > 0 ? "+" : ""}{mine.total} pts {ladder.boards!.week > 1 && <Movement moved={mine.moved} />}</p>
            ) : (
              <p className="muted">{ladder.season ? `You haven't logged a session in ${ladder.season.name} yet. Reserve a table and play four games to get on the board.` : "The next ladder season is coming soon."}</p>
            )}
            <Link href="/ladder">See the standings →</Link>
          </div>
          <div className="tile tile-pink">
            <h3>Your tables</h3>
            {myGames.length === 0 ? <p className="muted">No seats yet.</p> : (
              <ul className="small" style={{ paddingLeft: 18 }}>
                {myGames.map((g) => <li key={g.id}><Link href={`/games/${g.id}`}>{g.title}</Link> · {fmtWhen(g.starts_at)}</li>)}
              </ul>
            )}
            <Link href="/calendar">See the calendar →</Link>
          </div>
          <div className="tile">
            <h3>Want to play?</h3>
            <p className="muted">Reserve an open table on the calendar and invite your friends.</p>
            <Link className="btn btn-primary btn-sm" href="/calendar">Reserve a table</Link>
          </div>
        </div>

        <div className="card" style={{ maxWidth: 640 }}>
          <h3>My profile</h3>
          <form className="stack" action={updateProfile}>
            <label>Display name
              <input name="display_name" required maxLength={40} defaultValue={p?.display_name ?? ""} />
            </label>
            <div className="row-2">
              <label>City<input name="city" defaultValue={p?.city ?? ""} /></label>
              <label>Level
                <select name="skill" defaultValue={p?.skill ?? "beginner"}>
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </label>
            </div>
            <label>Favorite style
              <select name="style" defaultValue={p?.style ?? "american"}>
                <option value="american">American (NMJL)</option>
                <option value="riichi">Riichi</option>
                <option value="hong_kong">Hong Kong</option>
                <option value="chinese_official">Chinese Official</option>
                <option value="any">Happy to play any</option>
              </select>
            </label>
            <label>About me
              <textarea name="bio" defaultValue={p?.bio ?? ""} placeholder="How long you have played, what you love about it…" />
            </label>
            {error && <div className="notice notice-error" role="alert">{error}</div>}
            {saved && <div className="notice notice-info" role="status">Profile saved.</div>}
            <button className="btn btn-primary" type="submit">Save profile</button>
          </form>
        </div>
      </div>
    </section>
  );
}
