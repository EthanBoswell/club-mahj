import Link from "next/link";
import { markMessage } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/auth";
import { getContentStore } from "@/lib/content-store";
import { setupMessage } from "@/lib/setup-hint";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages | Club Mahj admin" };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export default async function Messages() {
  await requireAdmin("/admin/messages");
  const store = getContentStore();
  let setupError: string | null = null;
  const messages = store ? await store.messages().catch((e) => { setupError = setupMessage(e, "content.sql"); return []; }) : [];
  const open = messages.filter((m) => !m.handledAt).length;

  return (
    <section className="section">
      <div className="narrow" style={{ width: "min(820px, 100% - 32px)" }}>
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Messages</span></h1>
        <p className="lede">From the contact page. {open} waiting. Each one is also emailed to the club, so you can reply from your inbox.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to see messages.</p>}
        {setupError && <p className="notice notice-error" role="alert">{setupError}</p>}
        {messages.length === 0 && <p className="muted">No messages yet.</p>}
        <div className="stack">
          {messages.map((m) => (
            <article key={m.id} className="card" style={{ padding: 20, opacity: m.handledAt ? 0.6 : 1 }}>
              <div className="row">
                <strong>{m.name} · <a href={`mailto:${m.email}`}>{m.email}</a></strong>
                <span className="small muted">{fmt(m.createdAt)}</span>
              </div>
              <p style={{ whiteSpace: "pre-wrap", margin: "10px 0" }}>{m.message}</p>
              <form action={markMessage}>
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="handled" value={m.handledAt ? "no" : "yes"} />
                <button className="btn btn-ghost btn-sm" type="submit">{m.handledAt ? "Mark as waiting" : "Mark as handled"}</button>
              </form>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
