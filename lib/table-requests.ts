import { formatPrice } from "./payments/catalog";
import type { Product } from "./payments/catalog";

/** The drop-in fee until the admin changes it. */
export const DEFAULT_DROP_IN_FEE_CENTS = 1000;
/** The admin can't set the drop-in fee above this ($1,000). */
export const MAX_DROP_IN_FEE_CENTS = 100000;

/** Product id on drop-in orders, so the webhook knows to seat the player once Clover confirms. */
export const DROP_IN_PRODUCT_ID = "open-play-drop-in";

export type RequestStatus = "pending" | "accepted" | "seated" | "paid" | "declined" | "withdrawn";

export type TableRequest = {
  id: string;
  gameId: string;
  userId: string;
  name: string;
  note: string | null;
  status: RequestStatus;
  feeCents: number | null;
  createdAt: string;
};

/** The drop-in "product" for one request. The price comes from the request, which the database set. */
export function dropInProduct(feeCents: number, tableTitle: string): Product {
  return { id: DROP_IN_PRODUCT_ID, name: "Open play drop-in", note: tableTitle.slice(0, 100), priceCents: feeCents };
}

/**
 * Reads the admin's drop-in fee box ("10", "$7.50", "0"). Returns cents, or a message saying
 * what's wrong.
 */
export function parseDropInFee(raw: string): number | string {
  const v = raw.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return "Enter the fee in dollars, like 10 or 7.50.";
  const cents = Math.round(Number(v) * 100);
  if (cents > MAX_DROP_IN_FEE_CENTS) return `The fee can't be more than ${formatPrice(MAX_DROP_IN_FEE_CENTS)}.`;
  return cents;
}

/** What someone who isn't at the table sees about their request on the table page. */
export type AskState =
  | { kind: "ask" }
  | { kind: "pending"; requestId: string }
  | { kind: "pay"; requestId: string; feeCents: number }
  | { kind: "paid_not_seated" }
  | { kind: "declined" }
  | { kind: "full" }
  | { kind: "rejected" };

/** Picks the viewer's latest request for this table and turns it into what the page should offer. */
export function askState(
  mine: Pick<TableRequest, "id" | "status" | "feeCents" | "createdAt">[],
  opts: { full: boolean; rejected: boolean },
): AskState {
  const latest = [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (latest?.status === "pending") return { kind: "pending", requestId: latest.id };
  if (latest?.status === "accepted" && latest.feeCents) return { kind: "pay", requestId: latest.id, feeCents: latest.feeCents };
  if (latest?.status === "paid") return { kind: "paid_not_seated" };
  if (mine.some((r) => r.status === "declined")) return { kind: "declined" };
  if (opts.rejected) return { kind: "rejected" };
  if (opts.full) return { kind: "full" };
  return { kind: "ask" };
}

// ---------- Emails ----------
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function email(hello: string, lines: string[], link: { url: string; label: string }) {
  const text = [hello, "", ...lines, "", `${link.label}: ${link.url}`].join("\n");
  const html = `<p>${escape(hello)}</p>` + lines.map((l) => `<p>${escape(l)}</p>`).join("") +
    `<p><a href="${escape(link.url)}">${escape(link.label)}</a></p>`;
  return { text, html };
}

/** To the host: someone asked to join their table. */
export function joinRequestEmail(i: { hostName?: string; requesterName: string; member: boolean; tableTitle: string; when: string; note: string | null; url: string }) {
  const lines = [
    `${i.requesterName} asked to join ${i.tableTitle} (${i.when}).`,
    ...(i.note ? [`Their note: "${i.note}"`] : []),
    i.member
      ? `${i.requesterName} is a member, so if you accept they're seated right away.`
      : `${i.requesterName} isn't a member yet. If you accept, we'll hold a seat and ask them to pay the drop-in fee. They're seated once they pay.`,
  ];
  return {
    subject: `${i.requesterName} asked to join your table`,
    ...email(i.hostName ? `Hi ${i.hostName},` : "Hi,", lines, { url: i.url, label: "Accept or decline" }),
  };
}

/** To the person who asked: the host's answer. */
export function requestAnswerEmail(i: { name?: string; status: "seated" | "accepted" | "declined"; tableTitle: string; when: string; feeCents: number | null; url: string }) {
  const lines =
    i.status === "seated" ? [`You're in! The host accepted you at ${i.tableTitle} (${i.when}).`]
    : i.status === "accepted" ? [
        `The host accepted you at ${i.tableTitle} (${i.when}).`,
        `Your seat is held. Pay the ${formatPrice(i.feeCents ?? 0)} drop-in fee to take it.`,
      ]
    : [`Sorry, the host can't fit you at ${i.tableTitle} (${i.when}). Other tables may still have room on the club calendar.`];
  const subject = i.status === "declined" ? "About the table you asked to join" : i.status === "accepted" ? "You're accepted: pay to take your seat" : "You're in at Club Mahj open play";
  const link = i.status === "accepted" ? { url: i.url, label: "Pay and take your seat" } : i.status === "seated" ? { url: i.url, label: "See your table" } : { url: i.url, label: "See the calendar" };
  return { subject, ...email(i.name ? `Hi ${i.name},` : "Hi,", lines, link) };
}
