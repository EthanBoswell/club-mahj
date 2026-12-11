import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { GRACE_DAYS, REMIND_DAYS, membershipState } from "@/lib/payments/membership-service";
import { MEMBERSHIP_PRODUCT, formatPrice } from "@/lib/payments/catalog";
import { getClubSettings, getSignupSettings } from "@/lib/admin/store";
import { claimFreeMembership } from "@/app/actions";
import { signupOffer } from "@/lib/signup";
import { currentSale, memberStanding } from "@/lib/members";
import { cloverConfig } from "@/lib/payments/clover";
import { getMembershipStore } from "@/lib/payments/memberships";
import { getOrderStore } from "@/lib/payments/orders";

export const dynamic = "force-dynamic";
export const metadata = { title: "Membership | Club Mahj" };

const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function MembershipPage({ searchParams }: { searchParams: Promise<{ checkout?: string; error?: string; free?: string }> }) {
  const { checkout, error, free } = await searchParams;
  const user = await getUser();
  if (!user) redirect("/signin?returnTo=/membership");

  const store = getMembershipStore();
  const enabled = Boolean(store && getOrderStore() && cloverConfig());
  const membership = store ? await store.get(user.id) : null;
  const now = new Date();
  const state = membershipState(membership, now);
  const standing = memberStanding(user.profile?.member_status, membership, now);
  const sale = currentSale(await getClubSettings(), now);
  const regular = formatPrice(MEMBERSHIP_PRODUCT.priceCents);
  const price = sale ? formatPrice(sale.priceCents) : regular;
  // While the admin's free membership offer runs (supabase/open-signup.sql), nobody is asked to pay:
  // people without free time get a button to claim it, and people who have it see nothing to pay.
  const freeUntil = signupOffer(await getSignupSettings(), now).freeUntil;
  const onFreeTime = !!freeUntil && state.kind === "active" && state.paidThrough.getTime() <= freeUntil.getTime() + 60_000;
  const canClaim = !!freeUntil && standing.kind !== "rejected" && !(state.kind === "active" && state.paidThrough >= freeUntil);
  const claim = (
    <form action={claimFreeMembership}>
      <button className="btn btn-primary" type="submit">Get my free membership</button>
    </form>
  );
  const freeDay = freeUntil?.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });

  const renew = (label: string) => (
    <form action="/api/membership/renew" method="post">
      <button className="btn btn-primary" type="submit">{label}</button>
    </form>
  );

  return (
    <section className="page-head">
      <div className="narrow">
        <span className="eyebrow">Club Mahj membership</span>
        <h1><span className="gold-text">{price}/month</span></h1>
        {sale && (
          <p className="notice notice-info">
            {sale.label ?? "Sale"}: {price} instead of {regular}
            {sale.endsAt ? ` until ${sale.endsAt.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" })}` : ""}.
          </p>
        )}
        {checkout === "error" && <p className="notice notice-error" role="alert">We could not start your payment just now. Please try again in a moment.</p>}

        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {free && <p className="notice notice-info" role="status">You're a member! Head to the calendar to grab a seat.</p>}

        {canClaim ? (
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Membership is free through {freeDay}</h3>
            <p style={{ margin: 0 }}>No payment and no commitment. Press the button and you can reserve tables and sit at open play free right away.</p>
            {claim}
          </div>
        ) : onFreeTime ? (
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>You are a member, free</h3>
            <p style={{ margin: 0 }}>Your free membership runs through <strong>{freeDay}</strong>. There's nothing to pay, and it doesn't renew by itself.</p>
            <p style={{ margin: 0 }}><Link href="/calendar">See the calendar and grab a seat →</Link></p>
          </div>
        ) : standing.kind === "pending" ? (
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Your application is in</h3>
            <p style={{ margin: 0 }}>Club Mahj approves every new member. We will email you as soon as you are approved, with a link to pay for your first month.</p>
          </div>
        ) : standing.kind === "rejected" ? (
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Membership not approved</h3>
            <p style={{ margin: 0 }}>Your application was not approved. If you think this is a mistake, please get in touch with the club.</p>
          </div>
        ) : !enabled ? (
          <p className="notice notice-info">Online membership payments are not switched on yet. Please check back soon.</p>
        ) : (
          <div className="card" style={{ display: "grid", gap: 12 }}>
            {state.kind === "none" && (
              <>
                <h3 style={{ margin: 0 }}>You're approved</h3>
                <p className="lede" style={{ margin: 0 }}>Member pricing on Club Mahj events, faster reservations, and private member-hosted tables.</p>
                <p className="muted small" style={{ margin: 0 }}>Pay {price} for a month. It does not renew by itself: we email you before it ends.</p>
                {renew(`Pay ${price} and join`)}
              </>
            )}
            {state.kind === "active" && (
              <>
                <h3 style={{ margin: 0 }}>You are a member</h3>
                <p style={{ margin: 0 }}>Your membership runs through <strong>{fmt(state.paidThrough)}</strong>.</p>
                <p className="muted small" style={{ margin: 0 }}>We will email you about {REMIND_DAYS} days before it ends. Renewing early adds a month to your current end date.</p>
                {renew(`Renew for ${price}`)}
              </>
            )}
            {state.kind === "grace" && (
              <>
                <h3 style={{ margin: 0 }}>Time to renew</h3>
                <p style={{ margin: 0 }}>Your month ended on {fmt(state.paidThrough)}. You keep member pricing until <strong>{fmt(state.accessUntil)}</strong> ({GRACE_DAYS} days after).</p>
                {renew(`Renew for ${price}`)}
              </>
            )}
            {state.kind === "expired" && (
              <>
                <h3 style={{ margin: 0 }}>Your membership has ended</h3>
                <p style={{ margin: 0 }}>It ended on {fmt(state.paidThrough)}. You can rejoin any time.</p>
                {renew(`Rejoin for ${price}`)}
              </>
            )}

            {membership && (
              <form action="/api/membership/reminders" method="post" style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" name="enabled" defaultChecked={membership.remindersEnabled} />
                  Email me renewal reminders
                </label>
                <button className="btn btn-ghost btn-sm" type="submit">Save</button>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
