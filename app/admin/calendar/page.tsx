import Link from "next/link";
import { addCalendarSessions, cancelCalendarSession, restoreCalendarSession } from "@/app/admin/actions";
import SessionFields from "@/components/SessionFields";
import WeekCalendar from "@/components/WeekCalendar";
import { requireAdmin } from "@/lib/auth";
import { CLUB_TABLES, clubDate, isDate, weekOf, weekStart, type Session } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getReservations } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar | Club Mahj admin" };

export default async function AdminCalendar({ searchParams }: { searchParams: Promise<{ week?: string; msg?: string; error?: string }> }) {
  await requireAdmin("/admin/calendar");
  const { week: asked, msg, error } = await searchParams;
  const now = new Date();
  const week = weekStart(isDate(asked) ? asked : clubDate(now));
  const store = getCalendarStore();
  const { from, to } = weekOf(week);
  const sessions = store ? await store.between(from, to) : [];
  const reserved = await getReservations(sessions.filter((s) => s.kind === "open_play").map((s) => s.id));

  const tools = (s: Session) => {
    const n = reserved.get(s.id)?.length ?? 0;
    return (
    <>
    {s.kind === "open_play" && s.status === "scheduled" && (
      <div className="small"><strong>{n}</strong> of {s.tables} reserved{n > 0 ? ". Cancelling also cancels these tables." : ""}</div>
    )}
    <div className="actions">
      {s.status === "scheduled" ? (
        <>
          <Link className="btn btn-ghost btn-sm" href={`/admin/calendar/${s.id}`}>Edit</Link>
          <form action={cancelCalendarSession}>
            <input type="hidden" name="id" value={s.id} /><input type="hidden" name="week" value={week} />
            <button className="btn btn-danger btn-sm">Cancel</button>
          </form>
          {s.seriesId && (
            <form action={cancelCalendarSession}>
              <input type="hidden" name="id" value={s.id} /><input type="hidden" name="week" value={week} /><input type="hidden" name="later" value="yes" />
              <button className="btn btn-danger btn-sm">Cancel this and later weeks</button>
            </form>
          )}
        </>
      ) : (
        <form action={restoreCalendarSession}>
          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="week" value={week} />
          <button className="btn btn-ghost btn-sm">Restore</button>
        </form>
      )}
    </div>
    </>
    );
  };

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Club calendar</span></h1>
        <p className="lede">Put open play, club tables and lessons on the calendar. Open play and club tables share the club's {CLUB_TABLES} tables, and sessions at the same time can't use more than that. Lessons and classes have their own lesson table, so they never take one of those {CLUB_TABLES}, but only one lesson can run at a time. Members can see everything you publish.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on the calendar.</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <details className="card" style={{ margin: "20px 0" }} open={!!error}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>Add to the calendar</summary>
          <form className="stack" action={addCalendarSessions} style={{ marginTop: 16 }}>
            <SessionFields d={{ date: week >= clubDate(now) ? week : clubDate(now) }} repeat />
            <button className="btn btn-primary" type="submit">Add</button>
          </form>
        </details>

        <WeekCalendar week={week} sessions={sessions} basePath="/admin/calendar" actions={tools} now={now} />
      </div>
    </section>
  );
}
