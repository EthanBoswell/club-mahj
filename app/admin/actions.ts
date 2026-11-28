"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getAdminStore } from "@/lib/admin/store";
import { approveMember, changePaidThrough, rejectMember, saveSale, waiveMonths, type AdminDeps, type Result } from "@/lib/admin/service";
import { emailConfigured, sendEmail } from "@/lib/email/send";
import { approvalEmail } from "@/lib/email/templates";
import { getMembershipStore } from "@/lib/payments/memberships";
import { parseClubLocal } from "@/lib/time";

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
