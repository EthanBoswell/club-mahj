"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/config";
import { getContentStore } from "@/lib/content-store";
import { clubInbox, submitContact } from "@/lib/content-service";
import { clubDate } from "@/lib/calendar";
import { getGame, getUser } from "@/lib/data";
import { getLadderStore } from "@/lib/ladder-store";
import { logScores } from "@/lib/ladder-service";
import { emailConfigured, sendEmail } from "@/lib/email/send";
import { siteBase } from "@/lib/site";
import { reserveHref } from "@/lib/reservations";
import { joinRequestEmail, requestAnswerEmail } from "@/lib/table-requests";
import { getTableRequestStore } from "@/lib/table-requests-store";
import { fmtWhen } from "@/lib/time";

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

/**
 * The final step of reserving: the member has seen the session and pressed Confirm on
 * /calendar/reserve. This is the only place a table is created, so leaving that page (Back,
 * Cancel, or just closing it) never holds a table.
 */
export async function reserveTable(formData: FormData) {
  const sessionId = String(formData.get("session_id") ?? "");
  const week = String(formData.get("week") ?? "");
  const confirmPage = reserveHref(sessionId, week);
  const { supabase } = await authed(confirmPage);
  const { data, error } = await supabase.rpc("reserve_table", {
    s: sessionId,
    table_title: String(formData.get("title") ?? "").trim().slice(0, 80) || null,
    table_notes: String(formData.get("notes") ?? "").trim().slice(0, 500) || null,
  });
  if (error) redirect(`${confirmPage}&error=${encodeURIComponent(error.message)}`);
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
  const { supabase, user } = await authed(`/t/${token}`);
  const { data, error } = await supabase.rpc("join_with_invite", { token });
  if (error) return fail(`/t/${token}`, error.message);
  refresh(data as string);
  // A member is seated; anyone else gets a held seat and the table page asks them to pay the drop-in fee.
  const { data: seat } = await supabase.from("game_players").select("user_id").eq("game_id", data as string).eq("user_id", user.id).maybeSingle();
  redirect(seat ? `/games/${data}` : `/games/${data}?held=1`);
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

// ---------- Asking to join a table ----------
// Anyone with an account asks; the host accepts or declines. supabase/table-requests.sql enforces it.
// Emails are best-effort: a failed email never undoes the request or the answer.

async function notify(build: (lookup: NonNullable<ReturnType<typeof getTableRequestStore>>) => Promise<{ to: string; subject: string; text: string; html: string } | null>) {
  const store = getTableRequestStore();
  if (!store || !emailConfigured()) return;
  try {
    const message = await build(store);
    if (message) await sendEmail(message);
  } catch (e) {
    console.error("table request email failed:", e);
  }
}

export async function askToJoin(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  const { error } = await supabase.rpc("request_to_join", { g: id, request_note: note });
  if (error) return fail(`/games/${id}`, error.message);
  const game = await getGame(id);
  if (game) {
    const { data: member } = await supabase.rpc("is_member");
    await notify(async (store) => {
      const [host, me] = await Promise.all([store.contact(game.host_id), store.contact(user.id)]);
      if (!host) return null;
      return {
        to: host.email,
        ...joinRequestEmail({
          hostName: host.name, requesterName: me?.name || "Someone", member: member === true, tableTitle: game.title,
          when: fmtWhen(game.starts_at), note, url: `${siteBase()}/games/${id}`,
        }),
      };
    });
  }
  refresh(id);
  redirect(`/games/${id}?asked=1`);
}

export async function withdrawRequest(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase } = await authed(`/games/${id}`);
  const { error } = await supabase.rpc("withdraw_request", { r: String(formData.get("request_id")) });
  if (error) return fail(`/games/${id}`, error.message);
  refresh(id);
  redirect(`/games/${id}?withdrawn=1`);
}

export async function decideRequest(formData: FormData) {
  const id = String(formData.get("game_id"));
  const requestId = String(formData.get("request_id"));
  const accept = formData.get("answer") === "accept";
  const { supabase } = await authed(`/games/${id}`);
  const { data, error } = await supabase.rpc("decide_request", { r: requestId, accept });
  if (error) return fail(`/games/${id}`, error.message);
  const status = data as "seated" | "accepted" | "declined";
  const game = await getGame(id);
  if (game) {
    await notify(async (store) => {
      const req = await store.getRequest(requestId);
      const who = req && (await store.contact(req.userId));
      if (!req || !who) return null;
      return {
        to: who.email,
        ...requestAnswerEmail({
          name: who.name, status, tableTitle: game.title, when: fmtWhen(game.starts_at), feeCents: req.feeCents,
          url: status === "declined" ? `${siteBase()}/calendar` : `${siteBase()}/games/${id}`,
        }),
      };
    });
  }
  refresh(id);
  redirect(`/games/${id}?answered=${status}`);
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
// Any player at a reserved club table logs its 4 games; lib/ladder-service.ts checks the table
// and works out the points, then writes with the service-role key.
export async function logLadderScores(formData: FormData) {
  const id = String(formData.get("game_id"));
  const back = `/games/${id}`;
  const { user } = await authed(back);
  const store = getLadderStore();
  if (!store) return fail(back, "The ladder isn't switched on yet.");
  const game = await getGame(id);
  if (!game) return fail("/calendar", "That table was not found.");
  let r: { ok: boolean; message: string };
  try {
    r = await logScores(store, {
      id: game.id, sessionId: game.session_id, status: game.status, startsAt: game.starts_at,
      playedOn: clubDate(new Date(game.starts_at)), players: game.players,
    }, user.id, (k) => formData.get(k)?.toString() ?? null, new Date());
  } catch (e) {
    console.error("logging scores failed:", e);
    r = { ok: false, message: "Your scores couldn't be saved. Please try again, or let the club know." };
  }
  if (!r.ok) return fail(back, r.message);
  revalidatePath("/ladder");
  revalidatePath(back);
  redirect(`${back}?scored=1`);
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
