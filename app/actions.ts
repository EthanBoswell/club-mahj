"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/config";
import { getContentStore } from "@/lib/content-store";
import { clubInbox, submitContact } from "@/lib/content-service";
import { getUser } from "@/lib/data";
import { emailConfigured, sendEmail } from "@/lib/email/send";
import { siteBase } from "@/lib/site";

async function authed(returnTo: string) {
  if (!isConfigured) redirect(`${returnTo}?error=${encodeURIComponent("Preview mode: connect Supabase to turn this on.")}`);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/signin?returnTo=${encodeURIComponent(returnTo)}`);
  return { supabase, user: data.user };
}

const fail = (path: string, message: string): never =>
  redirect(`${path}?error=${encodeURIComponent(message)}`);

// ---------- Tables ----------
// Every table comes from an open-play session on the club calendar. The database functions in
// supabase/reservations.sql enforce who may reserve, change, cancel and join.

function refresh(id?: string) {
  revalidatePath("/calendar");
  revalidatePath("/games");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/games/${id}`);
}

export async function reserveTable(formData: FormData) {
  const sessionId = String(formData.get("session_id"));
  const week = String(formData.get("week") ?? "");
  const back = week ? `/calendar?week=${encodeURIComponent(week)}&` : "/calendar?";
  const { supabase } = await authed("/calendar");
  const { data, error } = await supabase.rpc("reserve_table", { s: sessionId, table_title: null, table_notes: null });
  if (error) redirect(`${back}error=${encodeURIComponent(error.message)}`);
  refresh(data as string);
  redirect(`/games/${data}?reserved=1`);
}

export async function updateTable(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase } = await authed(`/games/${id}`);
  const { error } = await supabase.rpc("update_table", {
    g: id, table_title: String(formData.get("title") ?? ""), table_notes: String(formData.get("notes") ?? ""),
  });
  if (error) return fail(`/games/${id}`, error.message);
  refresh(id);
  redirect(`/games/${id}?saved=1`);
}

export async function moveTable(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase } = await authed(`/games/${id}`);
  const { error } = await supabase.rpc("move_table", { g: id, s: String(formData.get("session_id")) });
  if (error) return fail(`/games/${id}`, error.message);
  refresh(id);
  redirect(`/games/${id}?moved=1`);
}

export async function cancelTable(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase } = await authed(`/games/${id}`);
  const { error } = await supabase.rpc("cancel_table", { g: id });
  if (error) return fail(`/games/${id}`, error.message);
  refresh(id);
  redirect("/calendar?cancelled=1");
}

export async function joinWithInvite(formData: FormData) {
  const token = String(formData.get("token"));
  const { supabase } = await authed(`/t/${token}`);
  const { data, error } = await supabase.rpc("join_with_invite", { token });
  if (error) return fail(`/t/${token}`, error.message);
  refresh(data as string);
  redirect(`/games/${data}`);
}

export async function takeSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  const { error } = await supabase.from("game_players").insert({ game_id: id, user_id: user.id });
  if (error) return fail(`/games/${id}`, error.message);
  revalidatePath(`/games/${id}`);
  revalidatePath("/games");
  redirect(`/games/${id}`);
}

export async function leaveSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  await supabase.from("game_players").delete().eq("game_id", id).eq("user_id", user.id);
  revalidatePath(`/games/${id}`);
  revalidatePath("/games");
  redirect(`/games/${id}`);
}

// ---------- Ladder ----------
async function ladderRpc(fn: string, args?: Record<string, unknown>) {
  const { supabase } = await authed("/ladder");
  const { error } = await supabase.rpc(fn, args);
  revalidatePath("/ladder");
  revalidatePath("/dashboard");
  if (error) return fail("/ladder", error.message);
  redirect("/ladder");
}

export const joinLadder = async () => ladderRpc("join_ladder");
export const leaveLadder = async () => ladderRpc("leave_ladder");
export async function challenge(formData: FormData) {
  return ladderRpc("issue_challenge", { target: String(formData.get("target")), note: String(formData.get("note") ?? "") || null });
}
export async function respond(formData: FormData) {
  return ladderRpc("respond_challenge", { challenge: String(formData.get("id")), accept: formData.get("accept") === "yes" });
}
export async function cancelChallenge(formData: FormData) {
  return ladderRpc("cancel_challenge", { challenge: String(formData.get("id")) });
}
export async function reportResult(formData: FormData) {
  return ladderRpc("report_result", { challenge: String(formData.get("id")), winner: String(formData.get("winner")) });
}
export async function confirmResult(formData: FormData) {
  return ladderRpc("confirm_result", { challenge: String(formData.get("id")) });
}
export async function disputeResult(formData: FormData) {
  return ladderRpc("dispute_result", { challenge: String(formData.get("id")) });
}

// ---------- Profile ----------
export async function updateProfile(formData: FormData) {
  const { supabase, user } = await authed("/dashboard");
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: String(formData.get("display_name")).trim(),
      city: String(formData.get("city") ?? "").trim() || null,
      skill: String(formData.get("skill")),
      style: String(formData.get("style")),
      bio: String(formData.get("bio") ?? "").trim() || null,
    })
    .eq("id", user.id);
  if (error) return fail("/dashboard", error.message);
  revalidatePath("/dashboard");
  redirect("/dashboard?saved=1");
}

// ---------- Contact ----------
export async function sendContactMessage(_prev: { ok: boolean; message: string } | null, formData: FormData) {
  const store = getContentStore();
  if (!store) return { ok: false, message: "Messages aren't switched on yet. Please email us directly." };
  const user = await getUser();
  return submitContact(
    { store, send: emailConfigured() ? sendEmail : undefined, inbox: clubInbox(), adminUrl: `${siteBase()}/admin/messages` },
    {
      name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? ""),
      message: String(formData.get("message") ?? ""), website: String(formData.get("website") ?? ""),
    },
    user?.id ?? null,
  );
}
