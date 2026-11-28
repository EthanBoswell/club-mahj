import Link from "next/link";
import { addFlyer, removeFlyer } from "@/app/admin/actions";
import FlyerPicker from "@/components/FlyerPicker";
import { requireAdmin } from "@/lib/auth";
import { getContentStore } from "@/lib/content-store";
import { currentFlyers } from "@/lib/flyers";
import { setupMessage } from "@/lib/setup-hint";

export const dynamic = "force-dynamic";
export const metadata = { title: "Flyers | Club Mahj admin" };

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : null;

export default async function Flyers({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  await requireAdmin("/admin/flyers");
  const { msg, error } = await searchParams;
  const store = getContentStore();
  let setupError: string | null = null;
  const flyers = store ? await store.flyers().catch((e) => { setupError = setupMessage(e, "content.sql"); return []; }) : [];
  const live = new Set(currentFlyers(flyers, new Date()).map((f) => f.id));

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Flyers</span></h1>
        <p className="lede">Upload a picture of a flyer (a photo or JPEG, PNG or WebP; big phone photos are shrunk automatically). It shows on the home page and the club calendar between the dates you pick.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on flyers.</p>}
        {setupError && <p className="notice notice-error" role="alert">{setupError}</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="card" style={{ margin: "20px 0" }}>
          <form className="stack" action={addFlyer}>
            <div className="row-2">
              <FlyerPicker />
              <label>Title<input name="title" required maxLength={100} placeholder="Holiday mahjong party" /></label>
            </div>
            <label>Link when tapped (optional)<input name="link" placeholder="/calendar or https://…" /></label>
            <div className="row-2">
              <label>First day shown (optional)<input name="from" type="date" /></label>
              <label>Last day shown (optional)<input name="until" type="date" /></label>
            </div>
            <button className="btn btn-primary" type="submit">Upload flyer</button>
          </form>
        </div>

        {flyers.length === 0 ? <p className="muted">No flyers yet.</p> : (
          <div className="grid grid-3">
            {flyers.map((f) => (
              <div key={f.id} className="tile" style={{ display: "grid", gap: 8 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.imageUrl} alt={f.title} className="flyer-img" />
                <strong>{f.title}</strong>
                <span className="small muted">
                  {live.has(f.id) ? "Showing now" : "Not showing now"}
                  {f.showFrom || f.showUntil ? ` · ${fmt(f.showFrom) ?? "now"} to ${fmt(f.showUntil) ?? "until removed"}` : " · until removed"}
                </span>
                {f.linkUrl && <span className="small">Links to {f.linkUrl}</span>}
                <form action={removeFlyer}>
                  <input type="hidden" name="id" value={f.id} />
                  <button className="btn btn-danger btn-sm" type="submit">Remove</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
