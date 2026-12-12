import Link from "next/link";
import { redirect } from "next/navigation";
import { reserveTable } from "@/app/actions";
import { clubDate, fmtDay, fmtTime } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getReservations, getUser } from "@/lib/data";
import { memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";
import { CHANGE_CUTOFF_HOURS, calendarHref, reserveHref, reserveState } from "@/lib/reservations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reserve a table | Club Mahj" };

type Search = { session?: string; week?: string; error?: string };

/**
 * Step 2 of reserving a table. Opening this page holds nothing: the table is only created when the
 * member presses Confirm. Back, Cancel, or simply leaving the page keeps every table free.
 */
export default async function ReservePage({ searchParams }: { searchParams: Promise<Search> }) {
  const { session: sessionId, week, error } = await searchParams;
  const back = calendarHref(week);
  if (!sessionId) redirect(back);

  const user = await getUser();
  if (!user) redirect(`/signin?returnTo=${encodeURIComponent(reserveHref(sessionId, week))}`);

  const session = await getCalendarStore()?.get(sessionId);
  if (!session) redirect(back);

  const now = new Date();
  const reserved = (await getReservations([session.id])).get(session.id) ?? [];
  const memberships = getMembershipStore();
  const standing = memberStanding(user.profile?.member_status, memberships ? await memberships.get(user.id) : null, now);
  const state = reserveState(session, reserved, { id: user.id, standing, admin: !!user.profile?.is_admin }, now);
  if (state?.kind === "yours") redirect(`/games/${state.gameId}`);

  const when = `${fmtDay(clubDate(new Date(session.startsAt)), { weekday: "long", month: "long", day: "numeric" })}, ${fmtTime(session.startsAt)}–${fmtTime(session.endsAt)} Eastern`;
  const defaultName = user.profile?.display_name ? `${user.profile.display_name}'s table` : "";

  return (
    <section className="section">
      <div className="narrow" style={{ width: "min(640px, 100% - 32px)" }}>
        <Link href={back} className="small">← Back to the calendar</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Set up a table</span></h1>
        <p className="notice notice-info" style={{ marginTop: 0 }}>Just want to play? You don't need this page. Go <Link href={back}>back to the calendar</Link> and press <strong>Take a seat</strong> on a table with an open seat.</p>
        <p className="lede">{session.title} · {when}</p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {state?.kind === "reserve" ? (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 14 }}>
            <p className="muted small" style={{ margin: 0 }}>
              {state.left} of {session.tables} table{session.tables > 1 ? "s" : ""} still free. Nothing is reserved until you press
              Confirm. Leave "I'm playing at this table" ticked to take a seat yourself, or untick it to leave all 4 seats open. After that you get an invite link to send to your friends, you can add people yourself, and you can cancel up to {CHANGE_CUTOFF_HOURS} hours before it starts.
            </p>
            <form className="stack" action={reserveTable}>
              <input type="hidden" name="session_id" value={session.id} />
              <input type="hidden" name="week" value={week ?? ""} />
              <label>Table name (optional)<input name="title" maxLength={80} placeholder={defaultName} /></label>
              <label>Note for your table (optional)<textarea name="notes" maxLength={500} /></label>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" name="play" defaultChecked style={{ width: "auto" }} />
                I'm playing at this table (take one of the 4 seats)
              </label>
              <div className="actions">
                <button className="btn btn-primary" type="submit">Confirm reservation</button>
                <Link className="btn btn-ghost" href={back}>Cancel</Link>
              </div>
            </form>
          </div>
        ) : (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 12 }}>
            <p style={{ margin: 0 }}>
              {state?.kind === "full" ? "All tables for this session are reserved."
                : state?.kind === "members_only" ? "Reserving a table is for members."
                : "This session isn't open for reservations."}
            </p>
            <div className="actions">
              {state?.kind === "members_only" && <Link className="btn btn-primary btn-sm" href="/membership">See membership</Link>}
              <Link className="btn btn-ghost btn-sm" href={back}>Back to the calendar</Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
