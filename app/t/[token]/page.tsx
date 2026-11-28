import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { joinWithInvite } from "@/app/actions";
import { getGameForInvite, getUser } from "@/lib/data";
import { fmtWhen } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "You're invited | Club Mahj" };

/** Where an invite link lands. Anyone with an approved account can join, member or not. */
export default async function Invite({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const [game, user] = await Promise.all([getGameForInvite(token), getUser()]);
  if (!game) notFound();
  if (user && game.players.some((p) => p.user_id === user.id)) redirect(`/games/${game.id}`);

  const here = `/t/${token}`;
  const left = game.seats - game.players.length;
  const status = user?.profile?.member_status;
  const over = game.status !== "open" || new Date(game.starts_at) <= new Date();

  return (
    <section className="section">
      <div className="narrow">
        <span className="eyebrow">You're invited</span>
        <h1><span className="gold-text">{game.title}</span></h1>
        <p className="lede">{game.host?.display_name ?? "A member"} invited you to play: {fmtWhen(game.starts_at)} at {game.location_name}.</p>
        <div className="card" style={{ display: "grid", gap: 12 }}>
          <p style={{ margin: 0 }}>At the table: {game.players.map((p) => p.name).join(", ")}. {left > 0 ? `${left} seat${left > 1 ? "s" : ""} left.` : "The table is full."}</p>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          {over ? (
            <p className="muted" style={{ margin: 0 }}>This table is no longer taking players.</p>
          ) : left <= 0 ? (
            <p className="muted" style={{ margin: 0 }}>Sorry, every seat is taken.</p>
          ) : !user ? (
            <>
              <p style={{ margin: 0 }}>You need a Club Mahj account, approved by the club, to take a seat. Guests don't pay for open play.</p>
              <div className="actions">
                <Link className="btn btn-primary" href={`/join?returnTo=${encodeURIComponent(here)}`}>Create an account</Link>
                <Link className="btn btn-ghost" href={`/signin?returnTo=${encodeURIComponent(here)}`}>Sign in</Link>
              </div>
            </>
          ) : status === "pending" ? (
            <p style={{ margin: 0 }}>Your account is waiting for the club to approve it. Once it's approved, open this link again to take your seat.</p>
          ) : status === "rejected" ? (
            <p style={{ margin: 0 }}>Your account wasn't approved, so you can't join through this link. Please contact the club.</p>
          ) : (
            <form action={joinWithInvite}>
              <input type="hidden" name="token" value={token} />
              <button className="btn btn-primary" type="submit">Take a seat</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
