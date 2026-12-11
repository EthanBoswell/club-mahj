"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore, saveSignupSettings } from "@/lib/admin/store";
import { parseSignup } from "@/lib/signup";
import { approveMember, changePaidThrough, rejectMember, saveSale, waiveMonths, type AdminDeps, type Result } from "@/lib/admin/service";
import { emailConfigured, sendEmail } from "@/lib/email/send";
import { approvalEmail } from "@/lib/email/templates";
import { getMembershipStore } from "@/lib/payments/memberships";
import { parseClubLocal } from "@/lib/time";
import { getCalendarStore } from "@/lib/calendar-store";
import { getContentStore } from "@/lib/content-store";
import { prepareVideoUpload, saveVideo, uploadFlyer } from "@/lib/content-service";
import { maxVideoMb } from "@/lib/videos";
import { addSessions, cancelSessions, editSession, restoreSession } from "@/lib/calendar-service";
import { clubDate } from "@/lib/calendar";
import type { SeasonForm } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";
import { setupMessage } from "@/lib/setup-hint";
import { formatPrice } from "@/lib/payments/catalog";
import { parseDropInFee } from "@/lib/table-requests";
import { getTableRequestStore } from "@/lib/table-requests-store";
import { createSeason, editSeason, endSeason, fixScores, reopenSeason, removeScores } from "@/lib/ladder-service";

const back = (path: string, r: Result): never =>
  redirect(`${path}?${r.ok ? "msg" : "error"}=${encodeURIComponent(r.message)}`);

async function setup(path: string): Promise<{ adminId: string; deps: AdminDeps }> {
  const user = await requireAdmin(path);
  const admin = getAdminStore();
  const memberships = getMembershipStore();
  if (!admin || !memberships) return back(path, { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn on admin changes." });
  return {
    adminId: user.id,
    deps: { admin, memberships, approvalEmail, send: emailConfigured() ? sendEmail : undefined },
  };
}

/** A date box ("2026-12-31") means the end of that day, club time. */
const endOfDay = (v: FormDataEntryValue | null) => (v ? parseClubLocal(`${v}T23:59:59`) : null);
const startOfDay = (v: FormDataEntryValue | null) => (v ? parseClubLocal(`${v}T00:00`) : null);

const MEMBERS = "/admin/members";

export async function approve(formData: FormData) {
  const { adminId, deps } = await setup(MEMBERS);
  const r = await approveMember(deps, adminId, String(formData.get("user_id")));
  revalidatePath(MEMBERS);
  back(MEMBERS, r);
}

export async function reject(formData: FormData) {
  const { adminId, deps } = await setup(MEMBERS);
  const r = await rejectMember(deps, adminId, String(formData.get("user_id")));
  revalidatePath(MEMBERS);
  back(MEMBERS, r);
}

export async function grant(formData: FormData) {
  const { adminId, deps } = await setup(MEMBERS);
  const r = await waiveMonths(deps, adminId, String(formData.get("user_id")), Number(formData.get("months")), String(formData.get("note") ?? ""));
  revalidatePath(MEMBERS);
  back(MEMBERS, r);
}

export async function setThrough(formData: FormData) {
  const { adminId, deps } = await setup(MEMBERS);
  const r = await changePaidThrough(deps, adminId, String(formData.get("user_id")), endOfDay(formData.get("paid_through")), String(formData.get("note") ?? ""));
  revalidatePath(MEMBERS);
  back(MEMBERS, r);
}

const PRICING = "/admin/pricing";

export async function updateSale(formData: FormData) {
  const { deps } = await setup(PRICING);
  const clear = formData.get("clear") === "yes";
  const r = await saveSale(deps.admin, {
    price: clear ? "" : String(formData.get("price") ?? ""),
    label: String(formData.get("label") ?? ""),
    starts: startOfDay(formData.get("starts")),
    ends: endOfDay(formData.get("ends")),
  });
  revalidatePath(PRICING);
  revalidatePath("/membership");
  back(PRICING, r);
}

export async function updateDropInFee(formData: FormData) {
  await requireAdmin(PRICING);
  const store = getTableRequestStore();
  if (!store) return back(PRICING, { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn on admin changes." });
  const cents = parseDropInFee(String(formData.get("fee") ?? ""));
  if (typeof cents === "string") return back(PRICING, { ok: false, message: cents });
  try {
    await store.saveDropInFee(cents);
  } catch (e) {
    console.error(e);
    return back(PRICING, { ok: false, message: "The fee couldn't be saved. Has supabase/table-requests.sql been run?" });
  }
  revalidatePath(PRICING);
  back(PRICING, { ok: true, message: cents === 0 ? "Drop-in is now free: accepted guests are seated straight away." : `Drop-in fee is now ${formatPrice(cents)}.` });
}

export async function updateSignup(formData: FormData) {
  await requireAdmin(PRICING);
  const rawDate = String(formData.get("free_until") ?? "");
  const parsed = parseSignup({ autoApprove: formData.get("auto_approve") === "yes", freeUntil: endOfDay(rawDate || null), rawDate }, new Date());
  if (typeof parsed === "string") return back(PRICING, { ok: false, message: parsed });
  try {
    await saveSignupSettings(parsed);
  } catch (e) {
    console.error(e);
    return back(PRICING, { ok: false, message: setupMessage(e, "open-signup.sql") });
  }
  revalidatePath(PRICING);
  revalidatePath("/join");
  revalidatePath("/admin");
  back(PRICING, {
    ok: true,
    message: parsed.autoApprove
      ? "Saved. New sign-ups are approved straight away. People already waiting aren't changed; approve them on the Members page."
      : "Saved. New sign-ups wait for an admin to approve them again.",
  });
}

// ---------- Calendar ----------
const CALENDAR = "/admin/calendar";

async function calendarSetup(path: string) {
  const user = await requireAdmin(path);
  const store = getCalendarStore();
  if (!store) return back(path, { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn on the calendar." });
  return { adminId: user.id, store };
}

const sessionForm = (f: FormData) => ({
  kind: String(f.get("kind") ?? ""), title: String(f.get("title") ?? ""), date: String(f.get("date") ?? ""),
  start: String(f.get("start") ?? ""), end: String(f.get("end") ?? ""), tables: String(f.get("tables") ?? ""),
  productId: String(f.get("productId") ?? ""), details: String(f.get("details") ?? ""), repeatWeeks: String(f.get("repeatWeeks") ?? "1"),
});

const weekPath = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${CALENDAR}?week=${date}&` : `${CALENDAR}?`);
const backTo = (url: string, r: { ok: boolean; message: string }): never =>
  redirect(`${url}${r.ok ? "msg" : "error"}=${encodeURIComponent(r.message)}`);

export async function addCalendarSessions(formData: FormData) {
  const { adminId, store } = await calendarSetup(CALENDAR);
  const form = sessionForm(formData);
  const r = await addSessions(store, form, adminId);
  revalidatePath(CALENDAR);
  revalidatePath("/calendar");
  backTo(weekPath(form.date), r);
}

export async function editCalendarSession(formData: FormData) {
  const id = String(formData.get("id"));
  const { store } = await calendarSetup(`${CALENDAR}/${id}`);
  const form = sessionForm(formData);
  const r = await editSession(store, id, form);
  revalidatePath(CALENDAR);
  revalidatePath("/calendar");
  if (!r.ok) backTo(`${CALENDAR}/${id}?`, r);
  backTo(weekPath(form.date), r);
}

export async function cancelCalendarSession(formData: FormData) {
  const { store } = await calendarSetup(CALENDAR);
  const r = await cancelSessions(store, String(formData.get("id")), formData.get("later") === "yes");
  revalidatePath(CALENDAR);
  revalidatePath("/calendar");
  backTo(weekPath(String(formData.get("week") ?? "")), r);
}

export async function restoreCalendarSession(formData: FormData) {
  const { store } = await calendarSetup(CALENDAR);
  const r = await restoreSession(store, String(formData.get("id")));
  revalidatePath(CALENDAR);
  revalidatePath("/calendar");
  backTo(weekPath(String(formData.get("week") ?? "")), r);
}

// ---------- Flyers and messages ----------
const FLYERS = "/admin/flyers";
const MESSAGES = "/admin/messages";

async function contentSetup(path: string) {
  const user = await requireAdmin(path);
  const store = getContentStore();
  if (!store) return back(path, { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn this on." });
  return { adminId: user.id, store };
}

export async function addFlyer(formData: FormData) {
  const { adminId, store } = await contentSetup(FLYERS);
  const file = formData.get("image");
  const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
  const r = await uploadFlyer(store, adminId, {
    title: String(formData.get("title") ?? ""), link: String(formData.get("link") ?? ""), bytes,
    showFrom: startOfDay(formData.get("from") || null), showUntil: endOfDay(formData.get("until") || null),
  }).catch((e): Result => {
    console.error("flyer upload failed:", e);
    return { ok: false, message: setupMessage(e, "content.sql") };
  });
  revalidatePath(FLYERS);
  revalidatePath("/");
  revalidatePath("/calendar");
  back(FLYERS, r);
}

export async function removeFlyer(formData: FormData) {
  const { store } = await contentSetup(FLYERS);
  const r = await store.removeFlyer(String(formData.get("id")))
    .then((): Result => ({ ok: true, message: "Flyer removed." }))
    .catch((e): Result => ({ ok: false, message: setupMessage(e, "content.sql") }));
  revalidatePath(FLYERS);
  revalidatePath("/");
  revalidatePath("/calendar");
  back(FLYERS, r);
}

// Videos upload from the browser straight to Supabase Storage (Vercel caps requests at 4.5 MB),
// so these two are called from the uploader with plain values, not a form post.
const VIDEOS = "/admin/videos";

export async function startVideoUpload(file: { name: string; size: number }) {
  await requireAdmin(VIDEOS);
  const store = getContentStore();
  if (!store) return { ok: false as const, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn this on." };
  return prepareVideoUpload(store, { name: String(file?.name ?? ""), size: Number(file?.size ?? 0) }, maxVideoMb())
    .catch((e) => {
      console.error("video upload link failed:", e);
      return { ok: false as const, message: setupMessage(e, "videos.sql") };
    });
}

export async function finishVideoUpload(input: { path: string; title: string; description: string }): Promise<Result> {
  const user = await requireAdmin(VIDEOS);
  const store = getContentStore();
  if (!store) return { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn this on." };
  const r = await saveVideo(store, user.id, {
    path: String(input?.path ?? ""), title: String(input?.title ?? ""), description: String(input?.description ?? ""),
  }, maxVideoMb()).catch((e): Result => {
    console.error("video save failed:", e);
    return { ok: false, message: setupMessage(e, "videos.sql") };
  });
  revalidatePath(VIDEOS);
  revalidatePath("/videos");
  return r;
}

export async function removeVideo(formData: FormData) {
  const { store } = await contentSetup(VIDEOS);
  const r = await store.removeVideo(String(formData.get("id")))
    .then((): Result => ({ ok: true, message: "Video removed." }))
    .catch((e): Result => ({ ok: false, message: setupMessage(e, "videos.sql") }));
  revalidatePath(VIDEOS);
  revalidatePath("/videos");
  back(VIDEOS, r);
}

export async function markMessage(formData: FormData) {
  const { store } = await contentSetup(MESSAGES);
  await store.setHandled(String(formData.get("id")), formData.get("handled") === "yes");
  revalidatePath(MESSAGES);
  redirect(MESSAGES);
}

// ---------- Ladder ----------
const LADDER = "/admin/ladder";

async function ladderStore(path: string) {
  const user = await requireAdmin(path);
  const store = getLadderStore();
  if (!store) return back(path, { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY to turn on the ladder." });
  return { store, adminId: user.id };
}

const seasonForm = (f: FormData): SeasonForm => ({
  name: String(f.get("name") ?? ""), startsOn: String(f.get("starts_on") ?? ""), weeks: String(f.get("weeks") ?? ""),
  bestPerWeek: String(f.get("best_per_week") ?? ""), minForAverage: String(f.get("min_for_average") ?? ""),
});

const ladderFailed = (e: unknown): Result & { id?: string } => {
  console.error("ladder change failed:", e);
  return { ok: false, message: setupMessage(e, "ladder-seasons.sql") };
};

function ladderChanged(id?: string) {
  revalidatePath("/ladder");
  revalidatePath("/");
  revalidatePath(LADDER);
  if (id) revalidatePath(`${LADDER}/${id}`);
}

export async function addSeason(formData: FormData) {
  const { store, adminId } = await ladderStore(LADDER);
  const r = await createSeason(store, seasonForm(formData), adminId).catch(ladderFailed);
  ladderChanged();
  if (r.ok && r.id) redirect(`${LADDER}/${r.id}?msg=${encodeURIComponent(r.message)}`);
  back(LADDER, r);
}

export async function updateSeason(formData: FormData) {
  const id = String(formData.get("id"));
  const path = `${LADDER}/${id}`;
  const { store } = await ladderStore(path);
  const r = await editSeason(store, id, seasonForm(formData)).catch(ladderFailed);
  ladderChanged(id);
  back(path, r);
}

export async function closeSeason(formData: FormData) {
  const id = String(formData.get("id"));
  const path = `${LADDER}/${id}`;
  const { store } = await ladderStore(path);
  const r = await endSeason(store, id, clubDate(new Date())).catch(ladderFailed);
  ladderChanged(id);
  back(path, r);
}

export async function openSeason(formData: FormData) {
  const id = String(formData.get("id"));
  const path = `${LADDER}/${id}`;
  const { store } = await ladderStore(path);
  const r = await reopenSeason(store, id).catch(ladderFailed);
  ladderChanged(id);
  back(path, r);
}

export async function fixLadderScores(formData: FormData) {
  const season = String(formData.get("season_id"));
  const path = `${LADDER}/${season}`;
  const { store, adminId } = await ladderStore(path);
  const r = await fixScores(store, String(formData.get("session_id")), (k) => formData.get(k)?.toString() ?? null, adminId).catch(ladderFailed);
  ladderChanged(season);
  back(path, r);
}

export async function removeLadderScores(formData: FormData) {
  const season = String(formData.get("season_id"));
  const path = `${LADDER}/${season}`;
  const { store } = await ladderStore(path);
  const r = await removeScores(store, String(formData.get("session_id"))).catch(ladderFailed);
  ladderChanged(season);
  back(path, r);
}
