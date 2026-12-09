import { formatPrice } from "./payments/catalog";
import { email } from "./table-requests";

// Hosts and admins seat people by hand, and players give up and take back seats.
// supabase/seat-management.sql enforces all of it; these lists must match the reasons it accepts.

export const ADD_REASONS = {
  member: "Member (open play is free)",
  paid_in_person: "Paid the drop-in fee in person",
  pay_online: "Will pay the drop-in fee online",
  host_guest: "Host's guest (free)",
  comp: "Comped by the club",
  makeup: "Make-up for a cancelled game",
  staff: "Club staff or teacher",
  other: "Other (say why in the note)",
} as const;
export type AddReason = keyof typeof ADD_REASONS;

export const REMOVE_REASONS = {
  their_request: "They asked to leave",
  no_show: "Didn't show up",
  moved: "Moved to another table",
  mistake: "Added by mistake",
  other: "Other (say why in the note)",
} as const;
export type RemoveReason = keyof typeof REMOVE_REASONS;

export const isAddReason = (v: string): v is AddReason => Object.hasOwn(ADD_REASONS, v);
export const isRemoveReason = (v: string): v is RemoveReason => Object.hasOwn(REMOVE_REASONS, v);

/** Short label for a seat a host filled by hand, shown to the host next to the name. */
export const ADD_REASON_SHORT: Record<AddReason, string> = {
  member: "Member",
  paid_in_person: "Paid in person",
  pay_online: "Paid online",
  host_guest: "Host's guest",
  comp: "Comp",
  makeup: "Make-up",
  staff: "Staff",
  other: "Added by host",
};

export type SeatAction = "added" | "removed" | "gave_up" | "took_back";

export type SeatChange = {
  id: string;
  userId: string;
  name: string;
  action: SeatAction;
  reason: string | null;
  note: string | null;
  byName: string | null;
  createdAt: string;
};

/** One line for the table's history, e.g. "Renee added Jo: Paid the drop-in fee in person". */
export function describeChange(c: Pick<SeatChange, "name" | "action" | "reason" | "note" | "byName">): string {
  const reason =
    c.action === "added" && c.reason && isAddReason(c.reason) ? ADD_REASONS[c.reason]
    : c.action === "removed" && c.reason && isRemoveReason(c.reason) ? REMOVE_REASONS[c.reason]
    : null;
  const head =
    c.action === "added" ? `${c.byName ?? "The host"} added ${c.name}`
    : c.action === "removed" ? `${c.byName ?? "The host"} removed ${c.name}`
    : c.action === "gave_up" ? `${c.name} gave up their seat`
    : `${c.name} took their seat back`;
  const why = [reason, c.note && `"${c.note}"`].filter(Boolean).join(" · ");
  return why ? `${head}: ${why}` : head;
}

/**
 * Whether the viewer gave up their seat here and could take it back: their latest change at this
 * table is giving it up, and a seat is still open.
 */
export function canTakeBack(mine: Pick<SeatChange, "action" | "createdAt">[], opts: { full: boolean; open: boolean; started: boolean }): boolean {
  const latest = [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return latest?.action === "gave_up" && opts.open && !opts.started && !opts.full;
}

/** What giving up a seat means for this person, shown before they press the button. */
export function giveUpNote(paidCents: number | null | undefined): string {
  return paidCents && paidCents > 0
    ? `Your seat opens up for someone else straight away. You paid ${formatPrice(paidCents)}, so you'll get a credit for your next drop-in seat (not a refund). While the seat is still open, you can take it back.`
    : "Your seat opens up for someone else straight away. While it's still open, you can take it back.";
}

/** Reads the person picked in a host's form. Supabase user ids are UUIDs. */
export const isUserId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ---------- Emails ----------
const hi = (name?: string) => (name ? `Hi ${name},` : "Hi,");

/** To the host (when someone else made the change): a player gave up or took back their seat. */
export function seatGivenUpEmail(i: { hostName?: string; playerName: string; tableTitle: string; when: string; url: string; tookBack?: boolean }) {
  const lines = i.tookBack
    ? [`${i.playerName} took their seat back at ${i.tableTitle} (${i.when}).`]
    : [`${i.playerName} gave up their seat at ${i.tableTitle} (${i.when}).`, "The seat is open again, so someone else can ask to join or you can add someone."];
  return {
    subject: i.tookBack ? `${i.playerName} is back at your table` : `${i.playerName} gave up their seat at your table`,
    ...email(hi(i.hostName), lines, { url: i.url, label: "See your table" }),
  };
}

/** To the person a host added. */
export function seatAddedEmail(i: { name?: string; byName: string; tableTitle: string; when: string; url: string; held: boolean; feeCents?: number | null }) {
  const lines = i.held
    ? [`${i.byName} saved you a seat at ${i.tableTitle} (${i.when}).`, `Pay the ${formatPrice(i.feeCents ?? 0)} drop-in fee to take it.`]
    : [`${i.byName} added you to ${i.tableTitle} (${i.when}). See you there!`];
  return {
    subject: i.held ? "A seat is saved for you: pay to take it" : "You've got a seat at Club Mahj open play",
    ...email(hi(i.name), lines, { url: i.url, label: i.held ? "Pay and take your seat" : "See your table" }),
  };
}

/** To the person a host removed. */
export function seatRemovedEmail(i: { name?: string; tableTitle: string; when: string; url: string; creditCents?: number | null }) {
  const lines = [
    `Your seat at ${i.tableTitle} (${i.when}) has been released by the host.`,
    ...(i.creditCents ? [`You paid ${formatPrice(i.creditCents)} for it, so you have a credit for your next drop-in seat.`] : []),
    "Questions? Just reply or contact the club.",
  ];
  return { subject: "Your Club Mahj seat was released", ...email(hi(i.name), lines, { url: i.url, label: "See the calendar" }) };
}

/** To the players at a table whose date or time changed. */
export function tableMovedEmail(i: { name?: string; tableTitle: string; was: string; now: string; url: string }) {
  return {
    subject: `New time for ${i.tableTitle}`,
    ...email(hi(i.name), [`${i.tableTitle} has moved from ${i.was} to ${i.now}.`, "Can't make the new time? You can give up your seat on the table page."], { url: i.url, label: "See your table" }),
  };
}
