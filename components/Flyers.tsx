import Link from "next/link";
import { getContentStore } from "@/lib/content-store";
import { currentFlyers } from "@/lib/flyers";

/** The admin's current flyers, for the home page and the calendar. Shows nothing when there are none. */
export default async function Flyers({ heading = "Coming up at Club Mahj" }: { heading?: string }) {
  const store = getContentStore();
  const flyers = store ? currentFlyers(await store.flyers().catch(() => []), new Date()) : [];
  if (flyers.length === 0) return null;
  return (
    <section className="flyers" aria-label={heading}>
      <h2 style={{ marginTop: 0 }}>{heading}</h2>
      <div className="grid grid-3">
        {flyers.map((f) => {
          // eslint-disable-next-line @next/next/no-img-element
          const img = <img src={f.imageUrl} alt={f.title} className="flyer-img" loading="lazy" />;
          if (!f.linkUrl) return <figure key={f.id} className="flyer">{img}</figure>;
          return f.linkUrl.startsWith("/")
            ? <Link key={f.id} href={f.linkUrl} className="flyer">{img}</Link>
            : <a key={f.id} href={f.linkUrl} className="flyer" target="_blank" rel="noopener noreferrer">{img}</a>;
        })}
      </div>
    </section>
  );
}
