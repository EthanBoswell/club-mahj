import DemoBanner from "@/components/DemoBanner";
import WeekCalendar from "@/components/WeekCalendar";
import { KIND_HELP, KIND_LABEL, clubDate, isDate, weekOf, weekStart, type Session, type SessionKind } from "@/lib/calendar";
import { demoSessions, getCalendarStore } from "@/lib/calendar-store";
import { formatPrice, getProduct } from "@/lib/payments/catalog";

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

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ week?: string; checkout?: string }> }) {
  const { week: asked, checkout } = await searchParams;
  const now = new Date();
  const week = weekStart(isDate(asked) ? asked : clubDate(now));
  const store = getCalendarStore();
  const { from, to } = weekOf(week);
  const sessions = store ? await store.between(from, to) : demoSessions(now).filter((s) => s.startsAt < to.toISOString() && s.endsAt > from.toISOString());

  return (
    <>
      <DemoBanner />
      <div className="wrap page-head">
        <span className="eyebrow">What's on</span>
        <h1 style={{ margin: 0 }}><span className="gold-text">Club calendar</span></h1>
        <p className="lede" style={{ marginTop: 10 }}>Open play, club tables, lessons and classes. All times are Eastern. Members will be able to reserve open tables here soon.</p>
        {checkout === "error" && <p className="notice notice-error" role="alert">We could not start your payment just now. Please try again in a moment.</p>}
      </div>
      <div className="wrap" style={{ paddingBottom: 40 }}>
        <div className="legend">
          {(Object.keys(KIND_LABEL) as SessionKind[]).map((k) => <span key={k} className={`l-${k}`} title={KIND_HELP[k]}>{KIND_LABEL[k]}</span>)}
        </div>
        <WeekCalendar week={week} sessions={sessions} basePath="/calendar" actions={(s) => <Book s={s} />} now={now} />
      </div>
    </>
  );
}
