/**
 * The site's public address, with no trailing slash. A SITE_URL saved without its scheme
 * ("example.com") would make redirects fail, so one is added. Falls back to `fallback`
 * (usually the address the request came in on) when SITE_URL is not set.
 */
export function siteBase(fallback = ""): string {
  const configured = process.env.SITE_URL?.trim();
  const base = configured ? (/^https?:\/\//i.test(configured) ? configured : `https://${configured}`) : fallback;
  return base.replace(/\/+$/, "");
}

/** Same as siteBase, falling back to the address the request was made to. */
export const siteOrigin = (request: Request): string => siteBase(new URL(request.url).origin);
