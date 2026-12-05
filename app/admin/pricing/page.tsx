import Link from "next/link";
import { updateDropInFee, updateSale } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore } from "@/lib/admin/store";
import { getTableRequestStore } from "@/lib/table-requests-store";
import { currentSale } from "@/lib/members";
import { MEMBERSHIP_PRODUCT, formatPrice } from "@/lib/payments/catalog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Prices | Club Mahj admin" };

/** "2026-12-01" for a date box, in club time. */
const dateBox = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : undefined;

export default async function Pricing({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  await requireAdmin("/admin/pricing");
  const { msg, error } = await searchParams;
  const store = getAdminStore();
  const s = store ? await store.getSettings() : null;
  const live = s ? currentSale(s, new Date()) : null;
  const regular = formatPrice(MEMBERSHIP_PRODUCT.priceCents);
  const requests = getTableRequestStore();
  const fee = requests ? await requests.dropInFee() : null;

  return (
    <section className="section">
      <div className="narrow">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Membership price</span></h1>
        <p className="lede">The regular price is {regular} a month. A sale price applies to every payment made while it runs. To let one person in free, give them free months on the Members page.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on the admin tools.</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {s?.salePriceCents && (
          <p className="notice notice-info">
            {live ? "Running now" : "Scheduled or ended"}: {formatPrice(s.salePriceCents)}{s.saleLabel ? ` (${s.saleLabel})` : ""}.
          </p>
        )}
        <div className="card">
          <form className="stack" action={updateSale}>
            <div className="row-2">
              <label>Sale price per month ($)
                <input name="price" inputMode="decimal" placeholder="35" defaultValue={s?.salePriceCents ? String(s.salePriceCents / 100) : ""} />
              </label>
              <label>Name shown to members (optional)
                <input name="label" maxLength={60} placeholder="Holiday sale" defaultValue={s?.saleLabel ?? ""} />
              </label>
            </div>
            <div className="row-2">
              <label>Starts (optional)
                <input name="starts" type="date" defaultValue={dateBox(s?.saleStartsAt ?? null)} />
              </label>
              <label>Last day (optional)
                <input name="ends" type="date" defaultValue={dateBox(s?.saleEndsAt ?? null)} />
              </label>
            </div>
            <div className="actions">
              <button className="btn btn-primary" type="submit">Save sale</button>
              {s?.salePriceCents && <button className="btn btn-ghost" type="submit" name="clear" value="yes">Remove sale</button>}
            </div>
          </form>
        </div>

        <h2 id="drop-in" style={{ marginTop: 32 }}>Open play drop-in fee</h2>
        <p className="muted">What someone who isn't a member pays when a host accepts them at an open play table. They pay through Clover, and they're seated once the payment goes through. Set it to 0 to make drop-ins free. A change applies to people accepted from now on.</p>
        <div className="card">
          <form className="stack" action={updateDropInFee}>
            <label>Drop-in fee ($)
              <input name="fee" inputMode="decimal" required placeholder="10" defaultValue={fee !== null ? String(fee / 100) : ""} />
            </label>
            <div className="actions">
              <button className="btn btn-primary" type="submit">Save fee</button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
