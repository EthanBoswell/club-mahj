import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore } from "@/lib/admin/store";
import { STANDING_LABEL, clubMonth, paymentsDue, shiftMonth } from "@/lib/members";
import { getMembershipStore, type Membership } from "@/lib/payments/memberships";

export const dynamic = "force-dynamic";
export const metadata = { title: "Who needs to pay | Club Mahj admin" };

const TZ = "America/New_York";
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

const REASON = { never_paid: "Approved, never paid", overdue: "Overdue", due: "Due" } as const;

export default async function Payments({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireAdmin("/admin/payments");
  const now = new Date();
  const asked = (await searchParams).month;
  const month = asked && /^\d{4}-\d{2}$/.test(asked) ? asked : clubMonth(now);
  const store = getAdminStore();
  const memberships = getMembershipStore();
  const people = store ? await store.listMembers() : [];
  const paid = new Map<string, Membership>((memberships ? await memberships.list() : []).map((m) => [m.userId, m]));
  const rows = paymentsDue(people, paid, month, now);

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Who needs to pay</span></h1>
        <p className="lede">Approved members whose paid month ends in {monthName(month)}.{month === clubMonth(now) ? " This month also lists anyone approved who hasn't paid yet or is overdue." : ""}</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on the admin tools.</p>}
        <div className="actions" style={{ margin: "16px 0" }}>
          <Link className="btn btn-ghost btn-sm" href={`/admin/payments?month=${shiftMonth(month, -1)}`}>← {monthName(shiftMonth(month, -1))}</Link>
          {month !== clubMonth(now) && <Link className="btn btn-ghost btn-sm" href="/admin/payments">This month</Link>}
          <Link className="btn btn-ghost btn-sm" href={`/admin/payments?month=${shiftMonth(month, 1)}`}>{monthName(shiftMonth(month, 1))} →</Link>
        </div>
        <div className="card">
          <h3>{monthName(month)} ({rows.length})</h3>
          {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody needs to pay this month.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Email</th><th></th><th>Paid through</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.person.id}>
                      <td>{r.person.displayName}</td>
                      <td>{r.person.email ? <a href={`mailto:${r.person.email}`}>{r.person.email}</a> : "—"}</td>
                      <td><span className={r.reason === "due" ? "badge" : "badge badge-pink"}>{REASON[r.reason]}</span></td>
                      <td>{r.membership ? fmtDate(r.membership.paidThrough) : "—"}</td>
                      <td>{STANDING_LABEL[r.standing.kind]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>Members also get an email reminder 5 days before their month ends. To waive a payment, give free months on the <Link href="/admin/members">Members</Link> page.</p>
        </div>
      </div>
    </section>
  );
}
