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

function Reserve({ s, state, week }: { s: Session; state: ReserveState | null; week: string }) {
  if (!state) return null;
  const left = "left" in state ? <div className="small muted">{state.left} of {s.tables} table{s.tables > 1 ? "s" : ""} free</div> : null;
  switch (state.kind) {
    case "reserve":
      return (
        <>
          {left}
          {/* Nothing is reserved yet: the next page asks the member to confirm, or go back. */}
          <Link className="btn btn-primary btn-sm" href={reserveHref(s.id, week)}>Reserve a table</Link>
        </>
      );
    case "yours":
      return <Link className="btn btn-gold btn-sm" href={`/games/${state.gameId}`}>Your table →</Link>;
    case "full":
      return <div className="small muted">All tables reserved</div>;
    case "started":
      return null;
    case "sign_in":
      return <>{left}<Link className="small" href={`/signin?returnTo=${encodeURIComponent(`/calendar?week=${week}`)}`}>Members: sign in to reserve</Link></>;
    case "members_only":
      return <>{left}<Link className="small" href="/membership">Reserving is for members</Link></>;
  }
}

/** Who reserved each table at an open-play session. Anyone can open a table and ask to join it. */
function Tables({ s, tables, viewerId, now }: { s: Session; tables: ReservedTable[]; viewerId: string | null; now: Date }) {
  if (s.kind !== "open_play" || tables.length === 0) return null;
  const started = new Date(s.startsAt) <= now;
  return (
    <ul className="small" style={{ listStyle: "none", padding: 0, margin: "6px 0", display: "grid", gap: 4 }}>
      {tables.map((t) => {
        const open = t.seats - t.players;
        return (
          <li key={t.gameId}>
            <Link href={`/games/${t.gameId}`}>{t.hostName}</Link>
            <span className="muted">
              {" "}· {open > 0 ? `${open} seat${open > 1 ? "s" : ""} open` : "full"}
              {!started && open > 0 && t.hostId !== viewerId ? " · ask to join" : ""}
            </span>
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
        <p className="lede" style={{ marginTop: 10 }}>Open play, club tables, lessons and classes. All times are Eastern. Members reserve an open table for free. Anyone with an account can see who reserved each table and ask to join it.</p>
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
            <Reserve s={s} week={week} state={reserveState(s, reserved.get(s.id) ?? [], viewer, now)} />
          </>
        )} now={now} />
      </div>
    </>
  );
}
