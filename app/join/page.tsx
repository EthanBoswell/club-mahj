import AuthForm from "@/components/AuthForm";
import DemoBanner from "@/components/DemoBanner";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";
import { CLUB_TZ } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Join({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  // An invite link sends guests here; after confirming their email they land back on it.
  const offer = signupOffer(await getSignupSettings(), new Date());
  // With open sign-up, newcomers land on the calendar to pick a table; otherwise on their application.
  const safe = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : offer.instant ? "/calendar" : "/membership";
  const freeUntil = offer.freeUntil?.toLocaleDateString("en-US", { timeZone: CLUB_TZ, month: "long", day: "numeric" }) ?? null;
  const lede = freeUntil
    ? `Join free through ${freeUntil}, no commitment. Create your account and you can sign up for open play and take a seat right away. Nothing renews by itself; after that, membership is $50 a month if you'd like to stay.`
    : offer.instant
      ? "Create your account and you can start playing right away. Membership is $50 a month. Your profile helps us seat you at the right table."
      : "Apply below. Club Mahj approves every new member, and once you are approved, membership is $50 a month. Your profile helps us seat you at the right table.";
  return (
    <>
      <DemoBanner />
      <section className="section">
        <div className="narrow">
          <span className="eyebrow">Membership</span>
          <h1><span className="gold-text">Join Club Mahj</span></h1>
          <p className="lede">{lede}</p>
          {safe.startsWith("/t/") && (
            <p className="notice notice-info">Joining a member's table? Create your account below{offer.instant ? " and you'll come right back to the table" : ". The club approves every account"}.</p>
          )}
          <div className="card"><AuthForm mode="join" returnTo={safe} instant={offer.instant} /></div>
        </div>
      </section>
    </>
  );
}
