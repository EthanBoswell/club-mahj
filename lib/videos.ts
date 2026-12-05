/**
 * Club videos. Files go straight from the admin's browser to Supabase Storage (the "videos"
 * bucket), because Vercel refuses any request over 4.5 MB. The server only hands out a one-time
 * upload address after checking the admin, then saves the details once the file has arrived.
 */

/** Largest video, in MB. Supabase's Free plan stops at 50 MB a file; on Pro, raise VIDEO_MAX_MB
 *  and the bucket's limit in videos.sql together. */
export function maxVideoMb(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.VIDEO_MAX_MB);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 50;
}

export type Video = {
  id: string;
  title: string;
  description: string | null;
  url: string;
  path: string;
  createdAt: string;
};

const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

/**
 * Checks the file the admin picked, before anything is uploaded. Goes by the file name's ending,
 * since some computers report no type for .mov files. Returns what to store it as, or a message.
 */
export function checkVideoFile(file: { name: string; size: number }, maxMb: number): { ext: string; type: string } | string {
  if (!file.name || file.size <= 0) return "Choose a video to upload.";
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  const type = TYPES[ext];
  if (!type) return "Videos need to be an MP4, MOV or WebM file.";
  if (file.size > maxMb * 1024 * 1024) {
    return `That video is ${(file.size / 1048576).toFixed(0)} MB; the limit is ${maxMb} MB. Trim it or save it at a lower quality and try again.`;
  }
  return { ext: ext === "m4v" ? "mp4" : ext, type };
}

/** Only names the server itself made ("<uuid>.mp4") are accepted back from the browser. */
export function isVideoPath(path: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|mov|webm)$/.test(path);
}
