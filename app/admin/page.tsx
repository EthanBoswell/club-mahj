import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore, getSignupSettings } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin | Club Mahj" };

export default async function AdminHome() {
  await requireAdmin("/admin");
  const store = getAdminStore();
  const pending = store ? (await store.listMembers()).filter((m) => m.status === "pending").length : 0;
  const signup = await getSignupSettings();

  return (
    <section className="section">
      <div className="wrap">
        <span className="eyebrow">Club admin</span>
        <h1><span className="gold-text">Admin</span></h1>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on the admin tools.</p>}
        <div className="grid grid-3" style={{ margin: "24px 0" }}>
          <div className="tile tile-pink">
            <h3>Members</h3>
            <p className="muted">{pending > 0 ? `${pending} application${pending > 1 ? "s" : ""} waiting for approval.` : "No applications waiting."}</p>
            <p className="muted small">Approve applications, give free months, and fix paid-through dates.</p>
            <Link href="/admin/members">Manage members →</Link>
          </div>
          <div className="tile">
            <h3>Who needs to pay</h3>
            <p className="muted small">Month by month: whose paid month ends, who is overdue, and who is approved but hasn't paid.</p>
            <Link href="/admin/payments">See this month →</Link>
          </div>
          <div className="tile tile-gold">
            <h3>Membership price</h3>
            <p className="muted small">Run a sale price for a set time. Everyone who pays during the sale gets it.</p>
            <Link href="/admin/pricing">Set a sale →</Link>
          </div>
          <div className="tile tile-pink">
            <h3>New sign-ups</h3>
            <p className="muted">{signup.autoApprove ? "Approved automatically right now." : "Wait for your approval."}</p>
            <p className="muted small">Let new people in without approval, and give them free membership for a while.</p>
            <Link href="/admin/pricing#signup">Change sign-ups →</Link>
          </div>
          <div className="tile">
            <h3>Drop-in fee</h3>
            <p className="muted small">What non-members pay when a host accepts them at an open play table. $10 unless you change it.</p>
            <Link href="/admin/pricing#drop-in">Change the fee →</Link>
          </div>
          <div className="tile tile-pink">
            <h3>Club calendar</h3>
            <p className="muted small">Publish open play, club tables, lessons and classes, once or every week.</p>
            <Link href="/admin/calendar">Open the calendar →</Link>
          </div>
          <div className="tile tile-gold">
            <h3>Flyers</h3>
            <p className="muted small">Upload a flyer picture to show on the home page and the calendar.</p>
            <Link href="/admin/flyers">Manage flyers →</Link>
          </div>
          <div className="tile">
            <h3>Videos</h3>
            <p className="muted small">Upload videos to show on the Videos page.</p>
            <Link href="/admin/videos">Manage videos →</Link>
          </div>
          <div className="tile tile-pink">
            <h3>Ladder seasons</h3>
            <p className="muted small">Start and end seasons, set how many sessions count, and fix scores.</p>
            <Link href="/admin/ladder">Manage the ladder →</Link>
          </div>
          <div className="tile">
            <h3>Messages</h3>
            <p className="muted small">Messages sent from the Contact us page.</p>
            <Link href="/admin/messages">Read messages →</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
