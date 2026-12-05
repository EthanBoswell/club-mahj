import Link from "next/link";
import { removeVideo } from "@/app/admin/actions";
import VideoUploader from "@/components/VideoUploader";
import { requireAdmin } from "@/lib/auth";
import { getContentStore } from "@/lib/content-store";
import { setupMessage } from "@/lib/setup-hint";
import { maxVideoMb } from "@/lib/videos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Videos | Club Mahj admin" };

export default async function AdminVideos({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  await requireAdmin("/admin/videos");
  const { msg, error } = await searchParams;
  const store = getContentStore();
  let setupError: string | null = null;
  const videos = store ? await store.videos().catch((e) => { setupError = setupMessage(e, "videos.sql"); return []; }) : [];
  const maxMb = maxVideoMb();

  return (
    <section className="section">
      <div className="wrap">
        <Link href="/admin" className="small">← Admin</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">Videos</span></h1>
        <p className="lede">Upload a video and it shows on the <Link href="/videos">Videos</Link> page for everyone. Phone videos work; pick &quot;Most Compatible&quot; on iPhone (Settings → Camera → Formats) so they play on every device.</p>
        {!store && <p className="notice notice-error">Add SUPABASE_SERVICE_ROLE_KEY to the site settings to turn on videos.</p>}
        {setupError && <p className="notice notice-error" role="alert">{setupError}</p>}
        {msg && <p className="notice notice-info" role="status">{msg}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        <div className="card" style={{ margin: "20px 0" }}>
          <VideoUploader maxMb={maxMb} />
        </div>

        {videos.length === 0 ? <p className="muted">No videos yet.</p> : (
          <div className="grid grid-3">
            {videos.map((v) => (
              <div key={v.id} className="tile" style={{ display: "grid", gap: 8 }}>
                <video src={`${v.url}#t=0.1`} controls preload="metadata" playsInline className="video-player" />
                <strong>{v.title}</strong>
                {v.description && <span className="small muted">{v.description}</span>}
                <form action={removeVideo}>
                  <input type="hidden" name="id" value={v.id} />
                  <button className="btn btn-danger btn-sm" type="submit">Remove</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
