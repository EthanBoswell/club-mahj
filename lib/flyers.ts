/** Flyer pictures: up to 4 MB, so an upload stays under Vercel's 4.5 MB request limit. */
export const MAX_FLYER_BYTES = 4 * 1024 * 1024;

export type Flyer = {
  id: string;
  title: string;
  imageUrl: string;
  imagePath: string;
  linkUrl: string | null;
  showFrom: string | null;
  showUntil: string | null;
};

const SIGNATURES: { ext: "jpg" | "png" | "webp"; type: string; test: (b: Uint8Array) => boolean }[] = [
  { ext: "jpg", type: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", type: "image/png", test: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v) },
  { ext: "webp", type: "image/webp", test: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP" },
];

/**
 * Checks an uploaded flyer by its actual bytes, not the name or type the browser claims.
 * Returns the file type to store it as, or a message for the admin.
 */
export function checkFlyerImage(bytes: Uint8Array): { ext: string; type: string } | string {
  if (bytes.length === 0) return "Choose a picture of the flyer.";
  if (bytes.length > MAX_FLYER_BYTES) return "That picture is over 4 MB. Save it smaller (or as a JPEG) and try again.";
  const match = SIGNATURES.find((s) => s.test(bytes));
  return match ? { ext: match.ext, type: match.type } : "Flyers need to be a JPEG, PNG or WebP picture.";
}

/** Checks the flyer's optional link: a page on this site ("/calendar") or an https address. */
export function checkFlyerLink(raw: string): string | null | { error: string } {
  const link = raw.trim();
  if (!link) return null;
  if (link.startsWith("/") && !link.startsWith("//")) return link;
  try {
    const u = new URL(link);
    if (u.protocol === "https:") return u.toString();
  } catch {}
  return { error: "The link must start with https:// or be a page on this site, like /calendar." };
}

/** Flyers showing right now, newest first. A flyer with no dates shows until it's removed. */
export function currentFlyers<F extends Pick<Flyer, "showFrom" | "showUntil">>(flyers: F[], now: Date): F[] {
  const t = now.toISOString();
  return flyers.filter((f) => (!f.showFrom || f.showFrom <= t) && (!f.showUntil || t < f.showUntil));
}
