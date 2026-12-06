import { getContentStore } from "@/lib/content-store";
import type { Video } from "@/lib/videos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Videos | Club Mahj", description: "Videos from Club Mahj: lessons, tips and club nights." };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export default async function Videos() {
  const store = getContentStore();
  const videos: Video[] = store ? await store.videos().catch(() => []) : [];
  return (
    <section className="section">
      <div className="wrap">
        <span className="eyebrow">Videos</span>
        <h1><span className="gold-text">Watch and learn</span></h1>
        <p className="lede">Lessons, tips and moments from the club.</p>
        {videos.length === 0 ? <p className="muted">No videos yet. Check back soon.</p> : (
          <div className="grid grid-2" style={{ marginTop: 20 }}>
            {videos.map((v) => (
              <article key={v.id} className="tile" style={{ display: "grid", gap: 8 }}>
                <video src={`${v.url}#t=0.1`} controls preload="metadata" playsInline className="video-player" aria-label={v.title} />
                <h3>{v.title}</h3>
                {v.description && <p className="muted small" style={{ whiteSpace: "pre-line" }}>{v.description}</p>}
                <span className="small muted">{fmt(v.createdAt)}</span>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
