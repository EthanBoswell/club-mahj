import Link from "next/link";
import { notFound } from "next/navigation";
import { editCalendarSession } from "@/app/admin/actions";
import SessionFields from "@/components/SessionFields";
import { requireAdmin } from "@/lib/auth";
import { clubDate } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit session | Club Mahj admin" };

/** "18:00" in club time, for a time box. */
const timeBox = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default async function EditSession({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/calendar/${id}`);
  const { error } = await searchParams;
  const store = getCalendarStore();
  const s = store ? await store.get(id) : null;
  if (!s) notFound();
  const date = clubDate(new Date(s.startsAt));

  return (
    <section className="section">
      <div className="narrow">
        <Link href={`/admin/calendar?week=${date}`} className="small">← Calendar</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Edit session</span></h1>
        {s.seriesId && <p className="muted">This session repeats weekly. Changes here apply to this date only.</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <div className="card">
          <form className="stack" action={editCalendarSession}>
            <input type="hidden" name="id" value={s.id} />
            <SessionFields d={{ kind: s.kind, title: s.title, date, start: timeBox(s.startsAt), end: timeBox(s.endsAt), tables: s.tables, productId: s.productId, details: s.details }} />
            <button className="btn btn-primary" type="submit">Save</button>
          </form>
        </div>
      </div>
    </section>
  );
}
