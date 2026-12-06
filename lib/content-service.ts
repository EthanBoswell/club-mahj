import { CONTACT_LIMIT_PER_HOUR, contactEmail, parseContact } from "./contact";
import type { ContentStore, NewFlyer } from "./content-store";
import { checkFlyerImage, checkFlyerLink } from "./flyers";
import type { EmailMessage } from "./email/send";
import { checkVideoFile, isVideoPath } from "./videos";

export type Result = { ok: boolean; message: string };

/** Where contact messages are emailed: CONTACT_EMAIL, or the address in EMAIL_FROM. */
export function clubInbox(env: Record<string, string | undefined> = process.env): string | null {
  const direct = env.CONTACT_EMAIL?.trim();
  if (direct) return direct;
  const from = env.EMAIL_FROM?.trim();
  return from ? (/<([^>]+)>/.exec(from)?.[1] ?? from) : null;
}

/**
 * Saves a contact message and emails it to the club. Spam (the hidden field) gets the same thanks
 * so bots learn nothing. A failed email still keeps the message, which the admin sees on the site.
 */
export async function submitContact(
  deps: { store: ContentStore; send?: (m: EmailMessage) => Promise<void>; inbox: string | null; adminUrl: string; now?: () => Date },
  form: { name: string; email: string; message: string; website?: string },
  userId: string | null,
): Promise<Result> {
  const thanks: Result = { ok: true, message: "Thanks! Your message is in, and we'll reply by email." };
  const parsed = parseContact(form);
  if (parsed === "spam") return thanks;
  if ("error" in parsed) return { ok: false, message: parsed.error };
  const now = (deps.now ?? (() => new Date()))();
  if ((await deps.store.messagesSince(parsed.email, new Date(now.getTime() - 3600000))) >= CONTACT_LIMIT_PER_HOUR) {
    return { ok: false, message: "We've already had a few messages from you this hour. We'll reply soon." };
  }
  await deps.store.saveMessage(parsed, userId);
  if (deps.send && deps.inbox) {
    try { await deps.send({ to: deps.inbox, ...contactEmail(parsed, deps.adminUrl) }); } catch { /* kept on the site either way */ }
  }
  return thanks;
}

/** Checks and stores an uploaded flyer. */
export async function uploadFlyer(
  store: ContentStore, adminId: string,
  input: { title: string; link: string; bytes: Uint8Array; showFrom: Date | null; showUntil: Date | null },
): Promise<Result> {
  const title = input.title.trim();
  if (!title) return { ok: false, message: "Give the flyer a title. It's used as the picture's description for screen readers." };
  if (title.length > 100) return { ok: false, message: "Keep the title under 100 characters." };
  const image = checkFlyerImage(input.bytes);
  if (typeof image === "string") return { ok: false, message: image };
  const link = checkFlyerLink(input.link);
  if (link && typeof link === "object") return { ok: false, message: link.error };
  if (input.showFrom && input.showUntil && input.showUntil <= input.showFrom) return { ok: false, message: "The last day must be after the first day." };
  const meta: NewFlyer = { title, linkUrl: link, showFrom: input.showFrom?.toISOString() ?? null, showUntil: input.showUntil?.toISOString() ?? null };
  await store.addFlyer(meta, { bytes: input.bytes, ...image }, adminId);
  return { ok: true, message: "Flyer added." };
}

/** Checks the picked video and hands back a one-time upload address for it. */
export async function prepareVideoUpload(
  store: ContentStore, file: { name: string; size: number }, maxMb: number,
): Promise<{ ok: true; path: string; uploadUrl: string; type: string } | { ok: false; message: string }> {
  const checked = checkVideoFile(file, maxMb);
  if (typeof checked === "string") return { ok: false, message: checked };
  const path = `${crypto.randomUUID()}.${checked.ext}`;
  return { ok: true, path, uploadUrl: await store.videoUploadUrl(path), type: checked.type };
}

/** Saves a video's details once its file has finished uploading. */
export async function saveVideo(
  store: ContentStore, adminId: string, input: { path: string; title: string; description: string }, maxMb: number,
): Promise<Result> {
  if (!isVideoPath(input.path)) return { ok: false, message: "That upload wasn't recognised. Please try again." };
  const title = input.title.trim();
  const description = input.description.trim();
  const discard = async (message: string): Promise<Result> => { await store.discardVideoFile(input.path); return { ok: false, message }; };
  if (!title) return discard("Give the video a title.");
  if (title.length > 100) return discard("Keep the title under 100 characters.");
  if (description.length > 1000) return discard("Keep the description under 1,000 characters.");
  const size = await store.uploadedVideoSize(input.path);
  if (size === null) return { ok: false, message: "The video didn't finish uploading. Please try again." };
  if (size > maxMb * 1024 * 1024) return discard(`That video is over ${maxMb} MB.`);
  await store.addVideo({ title, description: description || null }, input.path, adminId);
  return { ok: true, message: "Video added." };
}
