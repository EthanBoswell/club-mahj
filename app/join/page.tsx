import AuthForm from "@/components/AuthForm";
import DemoBanner from "@/components/DemoBanner";

export default async function Join({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  // An invite link sends guests here; after confirming their email they land back on it.
  const safe = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/membership";
  return (
    <>
      <DemoBanner />
      <section className="section">
        <div className="narrow">
          <span className="eyebrow">Membership</span>
          <h1><span className="gold-text">Join Club Mahj</span></h1>
          <p className="lede">Apply below. Club Mahj approves every new member, and once you are approved, membership is $50 a month. Your profile helps us seat you at the right table.</p>
          {safe.startsWith("/t/") && (
            <p className="notice notice-info">Joining a member's table? Create your account below. The club approves every account, and guests don't pay for open play.</p>
          )}
          <div className="card"><AuthForm mode="join" returnTo={safe} /></div>
        </div>
      </section>
    </>
  );
}
