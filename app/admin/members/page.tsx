import Link from "next/link";
import { approve, grant, reject, setThrough } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore, type MemberRecord } from "@/lib/admin/store";
import { MAX_GRANT_MONTHS, STANDING_LABEL, memberStanding } from "@/lib/members";
import { getMembershipStore, type Membership } from "@/lib/payments/memberships";

export const dynamic = "force-dynamic";
export const metadata = { title: "Members | Club Mahj admin" };

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

function Hidden({ id }: { id: string }) {
  return <input type="hidden" name="user_id" value={id} />;
}

function Tools({ m, me }: { m: MemberRecord; me: string }) {
  return (
    <details className="admin-tools">
      <summary>Manage</summary>
      <form action={grant} className="inline-fields">
        <Hidden id={m.id} />
        <select name="months" defaultValue="1" aria-label="Free months">
          {Array.from({ length: MAX_GRANT_MONTHS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} month{n > 1 ? "s" : ""}</option>)}
        </select>
        <input name="note" placeholder="Why (e.g. holiday sale)" maxLength={120} />
        <button className="btn btn-gold btn-sm">Give free months</button>
      </form>
      <form action={setThrough} className="inline-fields">
        <Hidden id={m.id} />
        <input name="paid_through" type="date" required aria-label="Paid through" />
        <input name="note" placeholder="Why (e.g. paid in cash)" maxLength={120} />
        <button className="btn btn-ghost btn-sm">Set paid through</button>
      </form>
      {m.status !== "approved" && (
        <form action={approve}><Hidden id={m.id} /><button className="btn btn-primary btn-sm">Approve</button></form>
      )}
      {m.status !== "rejected" && m.id !== me && (
        <form action={reject}><Hidden id={m.id} /><button className="btn btn-danger btn-sm">Mark not approved</button></form>
      )}
    </details>
  );
}

export default async function Members({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const me = await requireAdmin("/admin/members");
  const { msg, error } = await searchParams;
  const store = getAdminStore();
  const memberships = getMembershipStore();
  const people = store ? await store.listMembers() : [];
  const paid = new Map<string, Membership>((memberships ? await memberships.list() : []).map((m) => [m.userId, m]));
  const now = new Date();
  const pending = people.filter((p) => p.status === "pending");

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Members</span></h1>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on the admin tools.</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="card" style={{ margin: "20px 0" }}>
          <h3>Waiting for approval ({pending.length})</h3>
          {pending.length === 0 ? <p className="muted" style={{ margin: 0 }}>No applications right now.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Email</th><th>City</th><th>Applied</th><th></th></tr></thead>
                <tbody>
                  {pending.map((p) => (
                    <tr key={p.id}>
                      <td>{p.displayName}</td><td>{p.email ?? "—"}</td><td>{p.city ?? "—"}</td><td>{fmtDate(p.joinedAt)}</td>
                      <td>
                        <div className="inline-fields">
                          <form action={approve}><Hidden id={p.id} /><button className="btn btn-primary btn-sm">Approve</button></form>
                          <form action={reject}><Hidden id={p.id} /><button className="btn btn-ghost btn-sm">Decline</button></form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3>Everyone ({people.length})</h3>
          <p className="muted small">A member needs to be approved and paid up. Free months and date changes are logged with your name and the reason.</p>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Paid through</th><th></th></tr></thead>
              <tbody>
                {people.map((p) => {
                  const m = paid.get(p.id) ?? null;
                  const standing = memberStanding(p.status, m, now);
                  return (
                    <tr key={p.id}>
                      <td>{p.displayName}{p.isAdmin && <span className="badge badge-pink" style={{ marginLeft: 6 }}>Admin</span>}</td>
                      <td>{p.email ?? "—"}</td>
                      <td>{STANDING_LABEL[standing.kind]}</td>
                      <td>{m ? fmtDate(m.paidThrough) : "—"}</td>
                      <td><Tools m={p} me={me.id} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
