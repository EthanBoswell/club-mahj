import Link from "next/link";
import DemoBanner from "@/components/DemoBanner";
import Flyers from "@/components/Flyers";
import WeekCalendar from "@/components/WeekCalendar";
import { KIND_HELP, KIND_LABEL, clubDate, hasSeats, isDate, weekOf, weekStart, type Session, type SessionKind } from "@/lib/calendar";
import { demoSessions, getCalendarStore } from "@/lib/calendar-store";
import { getReservations, getUser, type ReservedTable } from "@/lib/data";
import { memberStanding } from "@/lib/members";
import { formatPrice, getProduct } from "@/lib/payments/catalog";
import { getMembershipStore } from "@/lib/payments/memberships";
import { reserveHref, reserveState, type ReserveState } from "@/lib/reservations";
import { startTableAndSit } from "@/app/actions";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";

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
 * Open play is just seats. While someone else's table has an open seat, the Take a seat buttons on
 * those tables are the only action. Once every table is full (or none is set up yet), Take a seat here
 * sets up the next free table and seats the person in one tap. Admins also get a quiet link to set up
 * a table they won't sit at.
 */
function Reserve({ s, state, week, seatsToTake, offer, admin }: { s: Session; state: ReserveState | null; week: string; seatsToTake: boolean; offer: boolean; admin: boolean }) {
  if (!state) return null;
  const setUp = <Link className="small" href={reserveHref(s.id, week)}>Admin: set up a table</Link>;
  const kind = state.kind === "members_only" && offer ? "reserve" : state.kind;
  switch (kind) {
    case "reserve":
      return (
        <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
          {!seatsToTake && (
            <form action={startTableAndSit}>
              <input type="hidden" name="session_id" value={s.id} />
              <input type="hidden" name="week" value={week} />
              <button className="btn btn-primary btn-sm" type="submit">Take a seat →</button>
            </form>
          )}
          {state.kind === "reserve" && admin && <div>{setUp}</div>}
        </div>
      );
    case "yours":
      return state.kind === "yours" ? <Link className="btn btn-gold btn-sm" href={`/games/${state.gameId}`}>Your table →</Link> : null;
    case "full":
      return seatsToTake ? null : <div className="small muted">All seats taken</div>;
    case "started":
      return null;
    case "sign_in":
      return seatsToTake ? null : <Link className="btn btn-primary btn-sm" href={`/signin?returnTo=${encodeURIComponent(`/calendar?week=${week}`)}`}>Sign in to take a seat</Link>;
    case "members_only":
      return seatsToTake ? null : <Link className="small" href="/membership">Membership needed to take a seat</Link>;
  }
  return null;
}

/** Tables someone has reserved at an open-play session. Taking a seat at one is the main action. */
function Tables({ s, tables, viewerId, now }: { s: Session; tables: ReservedTable[]; viewerId: string | null; now: Date }) {
  if (!hasSeats(s.kind) || tables.length === 0) return null;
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

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ week?: string; checkout?: string; error?: string; cancelled?: string; view?: string }> }) {
  const { week: asked, checkout, error, cancelled, view } = await searchParams;
  const openOnly = view === "open-play";
  const now = new Date();
  const week = weekStart(isDate(asked) ? asked : clubDate(now));
  const store = getCalendarStore();
  const { from, to } = weekOf(week);
  // Cancelled sessions come off the public calendar; the admin calendar still lists them so they can be restored.
  const sessions = (store ? await store.between(from, to) : demoSessions(now).filter((s) => s.startsAt < to.toISOString() && s.endsAt > from.toISOString()))
    .filter((s) => s.status !== "cancelled" && (!openOnly || hasSeats(s.kind)));
  const [reserved, user] = await Promise.all([getReservations(sessions.filter((s) => hasSeats(s.kind)).map((s) => s.id)), getUser()]);
  // While the free membership offer runs, anyone signed in can take a seat: the action makes them a free member first.
  const offer = !!signupOffer(await getSignupSettings(), now).freeUntil;
  const memberships = getMembershipStore();
  const viewer = user
    ? { id: user.id, standing: memberStanding(user.profile?.member_status, memberships ? await memberships.get(user.id) : null, now), admin: !!user.profile?.is_admin }
    : null;

  return (
    <>
      <DemoBanner />
      <div className="wrap page-head">
        <span className="eyebrow">What's on</span>
        <h1 style={{ margin: 0 }}><span className="gold-text">{openOnly ? "Find Open Play" : "Club calendar"}</span></h1>
        <p className="lede" style={{ marginTop: 10 }}>{openOnly ? "Open play and club tables." : "Open play, club tables, lessons and classes."} All times are Eastern. To play open play, press <strong>Take a seat</strong>. You're seated straight away.</p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {cancelled && <p className="notice notice-info" role="status">Your table is cancelled.</p>}
        {checkout === "error" && <p className="notice notice-error" role="alert">We could not start your payment just now. Please try again in a moment.</p>}
        {checkout === "unavailable" && <p className="notice notice-info" role="status">Online payment isn't switched on yet. Please contact the club to book.</p>}
      </div>
      <div className="wrap" style={{ paddingBottom: 40 }}>
        {!openOnly && <Flyers heading="Events and news" />}
        <div className="legend">
          {(Object.keys(KIND_LABEL) as SessionKind[]).filter(k => !openOnly || hasSeats(k)).map((k) => <span key={k} className={`l-${k}`} title={KIND_HELP[k]}>{KIND_LABEL[k]}</span>)}
        </div>
        <WeekCalendar week={week} sessions={sessions} basePath="/calendar" view={openOnly ? "open-play" : undefined} actions={(s) => (
          <>
            <Book s={s} />
            <Tables s={s} tables={reserved.get(s.id) ?? []} viewerId={user?.id ?? null} now={now} />
            <Reserve s={s} week={week} state={reserveState(s, reserved.get(s.id) ?? [], viewer, now)}
              seatsToTake={(reserved.get(s.id) ?? []).some((t) => t.seats > t.players && t.hostId !== user?.id) && new Date(s.startsAt) > now}
              offer={offer} admin={!!viewer?.admin} />
          </>
        )} now={now} />
      </div>
    </>
  );
}
