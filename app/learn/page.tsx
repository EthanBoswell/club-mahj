import Link from "next/link";
import DemoBanner from "@/components/DemoBanner";
import { clubDate, fmtDay, fmtTime } from "@/lib/calendar";
import { demoSessions, getCalendarStore } from "@/lib/calendar-store";
import { upcomingLessons } from "@/lib/lesson-list";
import { formatPrice, getProduct } from "@/lib/payments/catalog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Learn to Play | Club Mahj", description: "Find upcoming Mahjong lessons and classes." };

export default async function Learn() {
  const now = new Date();
  const end = new Date(now.getTime() + 60 * 86400000);
  const store = getCalendarStore();
  const lessons = upcomingLessons(store ? await store.between(now, end) : demoSessions(now), now, end);
  return (
    <>
      <DemoBanner />
      <section className="section">
        <div className="wrap">
          <span className="eyebrow">Pull up a chair</span>
          <h1 className="gold-text">Learn to Play</h1>
          <p className="lede">Find upcoming American Mahjong lessons. All times are Eastern.</p>
          <div className="stack" style={{maxWidth: 720}}>
            {lessons.map(s => {
              const date = fmtDay(clubDate(new Date(s.startsAt)), {weekday:"long", month:"long", day:"numeric", year:"numeric"});
              const time = `${fmtTime(s.startsAt)}–${fmtTime(s.endsAt)}`;
              const product = s.productId ? getProduct(s.productId) : undefined;
              const message = `I'd like to request a seat in ${s.title} on ${date}, ${time} ET. Please confirm availability.`;
              return <article key={s.id} className="card">
                <span className="eyebrow">{date}</span>
                <h2 style={{margin:"8px 0"}}>{s.title}</h2>
                <p>{time} ET{product ? " · " + formatPrice(product.priceCents) : ""}</p>
                {s.details && <p>{s.details}</p>}
                <Link className="btn btn-primary" href={`/contact?lesson=${encodeURIComponent(message)}`}>Request this lesson</Link>
                <p className="small muted">Your seat is confirmed by Club Mahj before payment.</p>
              </article>;
            })}
            {lessons.length === 0 && <div className="card"><p>No lessons are listed for the next 60 days yet. Ask about the next class.</p></div>}
            <div className="card"><h2>Need a different time?</h2><p>Request a private or group lesson for a date that works for you.</p><Link className="btn btn-ghost" href="/contact?lesson=I%27d%20like%20to%20request%20a%20private%20or%20group%20Mahjong%20lesson.%20My%20preferred%20dates%20are%3A%20">Request a private lesson</Link></div>
          </div>
        </div>
      </section>
    </>
  );
}
