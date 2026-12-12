import Link from "next/link";
import DemoBanner from "@/components/DemoBanner";
import Flyers from "@/components/Flyers";
import WeekCalendar from "@/components/WeekCalendar";
import { KIND_HELP, KIND_LABEL, clubDate, isDate, weekOf, weekStart, type Session, type SessionKind } from "@/lib/calendar";
import { demoSessions, getCalendarStore } from "@/lib/calendar-store";
import { getReservations, getUser, type ReservedTable } from "@/lib/data";
import { memberStanding } from "@/lib/members";
import { formatPrice, getProduct } from "@/lib/payments/catalog";
import { getMembershipStore } from "@/lib/payments/memberships";
import { reserveHref, reserveState, type ReserveState } from "@/lib/reservations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Club calendar | Club Mahj", description: "Open play, club tables, lessons and classes at Club Mahj." };

function Book({ s }: { s: Session }) {
  const product = s.kind === "lesson" && s.status === "scheduled" && s.productId ? getProduct(s.productId) : undefined;
  if (!product) return null;
  return (
    <form action="/api/checkout" method="post">
      <input type="hidden" name="productId" value={product.id} />
      <button className="btn btn-primary btn-sm" type="submit">Book · {formatPrice(product.priceCents)}</button>
    </form>
  );
}

/**
 * Reserving takes a WHOLE table (all 4 seats) for the member to host. It is deliberately the quieter
 * button whenever someone else's table still has a seat, so "take a seat" is never mistaken for it.
 */
function Reserve({ s, state, week, seatsToTake }: { s: Session; state: ReserveState | null; week: string; seatsToTake: boolean }) {
  if (!state) return null;
  const left = "left" in state ? <div className="small muted">{state.left} of {s.tables} table{s.tables > 1 ? "s" : ""} free to reserve</div> : null;
  switch (state.kind) {
    case "reserve":
      return (
        <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
          {left}
          {/* Nothing is reserved yet: the next page asks the member to confirm, or go back. */}
          <div><Link className={`btn ${seatsToTake ? "btn-ghost" : "btn-primary"} btn-sm`} href={reserveHref(s.id, week)}>Reserve a whole table</Link></div>
          <div className="small muted">Hosting your own group? This books an empty table of 4 for you.</div>
        </div>
      );
    case "yours":
      return <Link className="btn btn-gold btn-sm" href={`/games/${state.gameId}`}>Your table →</Link>;
    case "full":
      return <div className="small muted">All tables reserved</div>;
    case "started":
      return null;
    case "sign_in":
      return <>{left}<Link className="small" href={`/signin?returnTo=${encodeURIComponent(`/calendar?week=${week}`)}`}>Members: sign in to reserve a whole table</Link></>;
    case "members_only":
      return <>{left}<Link className="small" href="/membership">Reserving a whole table is for members</Link></>;
  }
}

/** Tables someone has reserved at an open-play session. Taking a seat at one is the main action. */
function Tables({ s, tables, viewerId, now }: { s: Session; tables: ReservedTable[]; viewerId: string | null; now: Date }) {
  if (s.kind !== "open_play" || tables.length === 0) return null;
  const started = new Date(s.startsAt) <= now;
  return (
    <ul className="small" style={{ listStyle: "none", padding: 0, margin: "8px 0", display: "grid", gap: 8 }}>
      {tables.map((t) => {
        const open = t.seats - t.players;
        const canTake = !started && open > 0 && t.hostId !== viewerId;
        return (
          <li key={t.gameId} style={{ display: "grid", gap: 4 }}>
            <div>
              <Link href={`/games/${t.gameId}`}><strong>{t.hostName}</strong>'s table</Link>
              <span className="muted"> · {open > 0 ? `${open} seat${open > 1 ? "s" : ""} open` : "full"}</span>
            </div>
            {canTake && <div><Link className="btn btn-primary btn-sm" href={`/games/${t.gameId}`}>Take a seat →</Link></div>}
          </li>
        );
      })}
    </ul>
  );
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ week?: string; checkout?: string; error?: string; cancelled?: string }> }) {
  const { week: asked, checkout, error, cancelled } = await searchParams;
  const now = new Date();
  const week = weekStart(isDate(asked) ? asked : clubDate(now));
  const store = getCalendarStore();
  const { from, to } = weekOf(week);
  // Cancelled sessions come off the public calendar; the admin calendar still lists them so they can be restored.
  const sessions = (store ? await store.between(from, to) : demoSessions(now).filter((s) => s.startsAt < to.toISOString() && s.endsAt > from.toISOString()))
    .filter((s) => s.status !== "cancelled");
  const [reserved, user] = await Promise.all([getReservations(sessions.filter((s) => s.kind === "open_play").map((s) => s.id)), getUser()]);
  const memberships = getMembershipStore();
  const viewer = user
    ? { id: user.id, standing: memberStanding(user.profile?.member_status, memberships ? await memberships.get(user.id) : null, now), admin: !!user.profile?.is_admin }
    : null;

  return (
    <>
      <DemoBanner />
      <div className="wrap page-head">
        <span className="eyebrow">What's on</span>
        <h1 style={{ margin: 0 }}><span className="gold-text">Club calendar</span></h1>
        <p className="lede" style={{ marginTop: 10 }}>Open play, club tables, lessons and classes. All times are Eastern. To play, press <strong>Take a seat</strong> on any table with an open seat. To host your own group of 4, use <strong>Reserve a whole table</strong>.</p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {cancelled && <p className="notice notice-info" role="status">Your table is cancelled.</p>}
        {checkout === "error" && <p className="notice notice-error" role="alert">We could not start your payment just now. Please try again in a moment.</p>}
        {checkout === "unavailable" && <p className="notice notice-info" role="status">Online payment isn't switched on yet. Please contact the club to book.</p>}
      </div>
      <div className="wrap" style={{ paddingBottom: 40 }}>
        <Flyers heading="Events and news" />
        <div className="legend">
          {(Object.keys(KIND_LABEL) as SessionKind[]).map((k) => <span key={k} className={`l-${k}`} title={KIND_HELP[k]}>{KIND_LABEL[k]}</span>)}
        </div>
        <WeekCalendar week={week} sessions={sessions} basePath="/calendar" actions={(s) => (
          <>
            <Book s={s} />
            <Tables s={s} tables={reserved.get(s.id) ?? []} viewerId={user?.id ?? null} now={now} />
            <Reserve s={s} week={week} state={reserveState(s, reserved.get(s.id) ?? [], viewer, now)}
              seatsToTake={(reserved.get(s.id) ?? []).some((t) => t.seats > t.players && t.hostId !== user?.id) && new Date(s.startsAt) > now} />
          </>
        )} now={now} />
      </div>
    </>
  );
}
