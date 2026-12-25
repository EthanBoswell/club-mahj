import Link from "next/link";
import type { ReactNode } from "react";
import { KIND_LABEL, addDays, byDay, clubDate, fmtDay, fmtTime, weekOf, type Session } from "@/lib/calendar";

/** One week of the club calendar, Sunday to Saturday, in Eastern time. */
export default function WeekCalendar({
  week, sessions, basePath, actions, now = new Date(), view,
}: {
  week: string; sessions: Session[]; basePath: string; view?: string; actions?: (s: Session) => ReactNode; now?: Date;
}) {
  const { days } = weekOf(week);
  const grouped = byDay(sessions, days);
  const today = clubDate(now);
  const link = (d: string) => `${basePath}?week=${d}${view ? "&view=" + encodeURIComponent(view) : ""}`;
  return (
    <div>
      <div className="row" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{fmtDay(days[0], { month: "long", day: "numeric" })} – {fmtDay(days[6], { month: "long", day: "numeric", year: "numeric" })}</h2>
        <div className="actions">
          <Link className="btn btn-ghost btn-sm" href={link(addDays(days[0], -7))}>← Previous week</Link>
          {!days.includes(today) && <Link className="btn btn-ghost btn-sm" href={view ? `${basePath}?view=${encodeURIComponent(view)}` : basePath}>This week</Link>}
          <Link className="btn btn-ghost btn-sm" href={link(addDays(days[0], 7))}>Next week →</Link>
        </div>
      </div>
      <div className="week">
        {days.map((d) => (
          <section key={d} className={d === today ? "day today" : "day"} aria-label={fmtDay(d, { weekday: "long", month: "long", day: "numeric" })}>
            <h3 className="day-head">{fmtDay(d)}</h3>
            {grouped.get(d)!.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nothing scheduled</p>}
            {grouped.get(d)!.map((s) => (
              <article key={s.id} className={`slot slot-${s.kind}${s.status === "cancelled" ? " slot-cancelled" : ""}`}>
                <div className="small"><strong>{fmtTime(s.startsAt)}–{fmtTime(s.endsAt)}</strong></div>
                <div className="slot-title">{s.title}</div>
                <div className="small muted">
                  {s.status === "cancelled" ? "Cancelled" : s.kind === "lesson" ? `${KIND_LABEL[s.kind]} · Lesson table` : `${KIND_LABEL[s.kind]} · ${s.tables} table${s.tables > 1 ? "s" : ""}`}
                </div>
                {s.details && s.status !== "cancelled" && <p className="small" style={{ margin: "4px 0 0" }}>{s.details}</p>}
                {actions?.(s)}
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
