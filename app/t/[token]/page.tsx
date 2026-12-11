import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { joinWithInvite } from "@/app/actions";
import { getGameForInvite, getUser } from "@/lib/data";
import { fmtWhen } from "@/lib/time";
import { isMember, memberStanding } from "@/lib/members";
import { formatPrice } from "@/lib/payments/catalog";
import { getMembershipStore } from "@/lib/payments/memberships";
import { DEFAULT_DROP_IN_FEE_CENTS } from "@/lib/table-requests";
import { getTableRequestStore } from "@/lib/table-requests-store";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";

export const dynamic = "force-dynamic";
export const metadata = { title: "You're invited | Club Mahj" };

/** Where an invite link lands. Members take a seat free; anyone else with an account pays the drop-in fee. */
export default async function Invite({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const [game, user] = await Promise.all([getGameForInvite(token), getUser()]);
  if (!game) notFound();
  if (user && game.players.some((p) => p.user_id === user.id)) redirect(`/games/${game.id}`);

  const here = `/t/${token}`;
  const left = game.seats - game.players.length;
  const status = user?.profile?.member_status;
  const now = new Date();
  const over = game.status !== "open" || new Date(game.starts_at) <= now;
  const memberships = getMembershipStore();
  const member = !!user && isMember(memberStanding(status, memberships ? await memberships.get(user.id) : null, now));
  const requests = getTableRequestStore();
  const fee = requests ? await requests.dropInFee() : DEFAULT_DROP_IN_FEE_CENTS;
  // Old tables from before the calendar never charge.
  // While membership is free (supabase/open-signup.sql), joining makes them a free member first, so nobody pays.
  const freeOffer = !!signupOffer(await getSignupSettings(), now).freeUntil;
  const pays = !!game.session_id && fee > 0 && !freeOffer;
  const feeLine = pays ? `Members play free. Everyone else pays the ${formatPrice(fee)} open play drop-in fee to take the seat.` : "";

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
              <p style={{ margin: 0 }}>You need a Club Mahj account to take a seat. {feeLine}</p>
              <div className="actions">
                <Link className="btn btn-primary" href={`/join?returnTo=${encodeURIComponent(here)}`}>Create an account</Link>
                <Link className="btn btn-ghost" href={`/signin?returnTo=${encodeURIComponent(here)}`}>Sign in</Link>
              </div>
            </>
          ) : status === "rejected" ? (
            <p style={{ margin: 0 }}>Your account wasn't approved, so you can't join through this link. Please contact the club.</p>
          ) : (
            <form action={joinWithInvite}>
              <input type="hidden" name="token" value={token} />
              {pays && !member && <p style={{ marginTop: 0 }}>We'll hold your seat, then you pay the {formatPrice(fee)} drop-in fee with Clover to take it.</p>}
              <button className="btn btn-primary" type="submit">{pays && !member ? "Hold my seat" : "Take a seat"}</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
