"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { finishVideoUpload, startVideoUpload } from "@/app/admin/actions";

// Sends the file straight to Supabase Storage with a one-time address from the server, so big
// videos never pass through Vercel (which refuses anything over 4.5 MB). Shows progress as it goes.
function put(url: string, file: File, type: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let reason = "";
      try { reason = JSON.parse(xhr.responseText)?.message ?? ""; } catch {}
      reject(new Error(/maximum allowed size|too large/i.test(reason) ? "too-big" : reason || `status ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(file);
  });
}

export default function VideoUploader({ maxMb }: { maxMb: number }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get("video");
    if (!(file instanceof File) || file.size === 0) return setNote({ ok: false, text: "Choose a video to upload." });
    setBusy(true);
    setNote(null);
    setProgress(0);
    try {
      const start = await startVideoUpload({ name: file.name, size: file.size });
      if (!start.ok) return setNote({ ok: false, text: start.message });
      try {
        await put(start.uploadUrl, file, start.type, setProgress);
      } catch (err) {
        const tooBig = err instanceof Error && err.message === "too-big";
        return setNote({ ok: false, text: tooBig
          ? "Supabase refused the video as too large. Trim it or save it at a lower quality and try again."
          : "The upload stopped part way. Check the internet connection and try again." });
      }
      const r = await finishVideoUpload({ path: start.path, title: String(data.get("title") ?? ""), description: String(data.get("description") ?? "") });
      setNote({ ok: r.ok, text: r.message });
      if (r.ok) { form.current?.reset(); router.refresh(); }
    } catch {
      setNote({ ok: false, text: "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <form ref={form} className="stack" onSubmit={submit}>
      <div className="row-2">
        <label>Video file (MP4, MOV or WebM, up to {maxMb} MB)
          <input name="video" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm" required disabled={busy} />
        </label>
        <label>Title<input name="title" required maxLength={100} placeholder="How to read the card" disabled={busy} /></label>
      </div>
      <label>Description (optional)<textarea name="description" maxLength={1000} rows={3} disabled={busy} /></label>
      {progress !== null && (
        <div role="status" className="small">
          <progress value={progress} max={100} style={{ width: "100%" }} /> Uploading… {progress}% (keep this page open)
        </div>
      )}
      {note && <p className={`notice ${note.ok ? "notice-info" : "notice-error"}`} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload video"}</button>
    </form>
  );
}
