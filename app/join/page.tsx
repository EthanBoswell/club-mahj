import AuthForm from "@/components/AuthForm";
import DemoBanner from "@/components/DemoBanner";

export default function Join() {
  return (
    <>
      <DemoBanner />
      <section className="section">
        <div className="narrow">
          <span className="eyebrow">Membership</span>
          <h1><span className="gold-text">Join Club Mahj</span></h1>
          <p className="lede">Apply below. Club Mahj approves every new member, and once you are approved, membership is $50 a month. Your profile helps us seat you at the right table.</p>
          <div className="card"><AuthForm mode="join" returnTo="/membership" /></div>
        </div>
      </section>
    </>
  );
}
