"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/config";
import { getContentStore } from "@/lib/content-store";
import { clubInbox, submitContact } from "@/lib/content-service";
import { clubDate } from "@/lib/calendar";
import { getGame, getSeatDetails, getUser } from "@/lib/data";
import { getLadderStore } from "@/lib/ladder-store";
import { logScores } from "@/lib/ladder-service";
import { emailConfigured, sendEmail } from "@/lib/email/send";
import { siteBase } from "@/lib/site";
import { calendarHref, reserveHref } from "@/lib/reservations";
import { joinRequestEmail, requestAnswerEmail } from "@/lib/table-requests";
import { isAddReason, isRemoveReason, isUserId, seatAddedEmail, seatGivenUpEmail, seatRemovedEmail, tableMovedEmail } from "@/lib/seats";
import { getTableRequestStore } from "@/lib/table-requests-store";
import { fmtWhen } from "@/lib/time";

async function authed(returnTo: string) {
  if (!isConfigured) redirect(`${returnTo}?error=${encodeURIComponent("Preview mode: connect Supabase to turn this on.")}`);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/signin?returnTo=${encodeURIComponent(returnTo)}`);
  return { supabase, user: data.user };
}

/**
 * While the admin's free membership offer runs, makes the signed-in person a free member before
 * they reserve or join a table, so they're never asked for a fee. Does nothing when there is no
 * offer, or before supabase/free-membership-everyone.sql has been run.
 */
async function claimIfOffered(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { error } = await supabase.rpc("claim_free_membership");
  if (error && !/function|schema cache|PGRST202/i.test(error.message)) console.error("free membership claim failed:", error.message);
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
  await claimIfOffered(supabase);
  const { data, error } = await supabase.rpc("reserve_table", {
    s: sessionId,
    table_title: String(formData.get("title") ?? "").trim().slice(0, 80) || null,
    table_notes: String(formData.get("notes") ?? "").trim().slice(0, 500) || null,
  });
  if (error) redirect(`${confirmPage}&error=${encodeURIComponent(error.message)}`);
  // "I'm playing at this table" is ticked by default, so whoever sets up a table sits at it unless they say not.
  const playing = formData.get("play") === "on";
  if (playing) await seatMyself(supabase, data as string);
  refresh(data as string);
  redirect(`/games/${data}?reserved=1${playing ? "&playing=1" : ""}`);
}

/** Puts the signed-in person in a seat at a table they just set up, through the same step as "Take a seat myself". */
async function seatMyself(supabase: Awaited<ReturnType<typeof createClient>>, gameId: string) {
  const { data: me } = await supabase.auth.getUser();
  if (!me.user) return;
  const { data: member } = await supabase.rpc("is_member");
  const { error } = await supabase.rpc("host_add_player", { g: gameId, person: me.user.id, why: member ? "member" : "staff", why_note: null });
  if (error) console.error("seating the table's creator failed:", error.message);
}

/**
 * Open play "Take a seat" when no table has an open seat yet: sets up the next free table at the
 * session and seats the person at it, in one tap.
 */
export async function startTableAndSit(formData: FormData) {
  const sessionId = String(formData.get("session_id") ?? "");
  const back = calendarHref(String(formData.get("week") ?? ""));
  const { supabase } = await authed(back);
  await claimIfOffered(supabase);
  const { data, error } = await supabase.rpc("reserve_table", { s: sessionId, table_title: null, table_notes: null });
  if (error) redirect(`${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(error.message)}`);
  await seatMyself(supabase, data as string);
  refresh(data as string);
  redirect(`/games/${data}?seat=taken`);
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

/** Changes the table's date/time by moving it to another open session. Everyone at it is emailed. */
export async function moveTable(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  const before = await getGame(id);
  const { error } = await supabase.rpc("move_table", { g: id, s: String(formData.get("session_id")) });
  if (error) return fail(`/games/${id}`, error.message);
  const after = await getGame(id);
  if (before && after && before.starts_at !== after.starts_at) {
    for (const p of after.players.filter((p) => p.user_id !== user.id)) {
      await notify(async (store) => {
        const who = await store.contact(p.user_id);
        return who && {
          to: who.email,
          ...tableMovedEmail({ name: who.name, tableTitle: after.title, was: fmtWhen(before.starts_at), now: fmtWhen(after.starts_at), url: `${siteBase()}/games/${id}` }),
        };
      });
    }
  }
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
  await claimIfOffered(supabase);
  const { data, error } = await supabase.rpc("join_with_invite", { token });
  if (error) return fail(`/t/${token}`, error.message);
  refresh(data as string);
  // A member is seated; anyone else gets a held seat and the table page asks them to pay the drop-in fee.
  const { data: seat } = await supabase.from("game_players").select("user_id").eq("game_id", data as string).eq("user_id", user.id).maybeSingle();
  redirect(seat ? `/games/${data}` : `/games/${data}?held=1`);
}

/**
 * Take a seat, straight away. No request and no waiting for the host.
 * For a calendar table this goes through join_with_invite, the same database function as the invite
 * link: members (including everyone on the free membership offer) and anyone when the drop-in fee is
 * $0 are seated at once; anyone else gets the seat held and pays the drop-in fee on the next screen.
 */
export async function takeSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  await claimIfOffered(supabase);
  const token = await getTableRequestStore()?.inviteToken(id);
  if (token) {
    const { error } = await supabase.rpc("join_with_invite", { token });
    if (error) return fail(`/games/${id}`, error.message);
  } else {
    // Older tables not on the calendar, or no service key: members insert their own seat.
    const { error } = await supabase.from("game_players").insert({ game_id: id, user_id: user.id });
    if (error) return fail(`/games/${id}`, error.message);
  }
  refresh(id);
  const { data: seat } = await supabase.from("game_players").select("user_id").eq("game_id", id).eq("user_id", user.id).maybeSingle();
  redirect(seat ? `/games/${id}?seat=taken` : `/games/${id}?held=1`);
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
  await claimIfOffered(supabase);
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

// ---------- Managing seats ----------
// The table's host and admins add, remove and swap players; players give up and take back their own
// seat. supabase/seat-management.sql enforces who may do what. Emails are best-effort.

/** Emails the host about a player's own change, unless the host made it. */
async function tellHost(gameId: string, actorId: string, tookBack: boolean) {
  const game = await getGame(gameId);
  if (!game || game.host_id === actorId) return;
  await notify(async (store) => {
    const [host, me] = await Promise.all([store.contact(game.host_id), store.contact(actorId)]);
    return host && {
      to: host.email,
      ...seatGivenUpEmail({ hostName: host.name, playerName: me?.name || "A player", tableTitle: game.title, when: fmtWhen(game.starts_at), url: `${siteBase()}/games/${gameId}`, tookBack }),
    };
  });
}

async function tellAdded(gameId: string, personId: string, actorId: string, held: boolean) {
  const game = await getGame(gameId);
  if (!game || personId === actorId) return;
  await notify(async (store) => {
    const [who, by, fee] = await Promise.all([store.contact(personId), store.contact(actorId), held ? store.dropInFee() : Promise.resolve(null)]);
    return who && {
      to: who.email,
      ...seatAddedEmail({ name: who.name, byName: by?.name || "The host", tableTitle: game.title, when: fmtWhen(game.starts_at), url: `${siteBase()}/games/${gameId}`, held, feeCents: fee }),
    };
  });
}

async function tellRemoved(gameId: string, personId: string, actorId: string, creditCents: number | null) {
  const game = await getGame(gameId);
  if (!game || personId === actorId) return;
  await notify(async (store) => {
    const who = await store.contact(personId);
    return who && {
      to: who.email,
      ...seatRemovedEmail({ name: who.name, tableTitle: game.title, when: fmtWhen(game.starts_at), url: `${siteBase()}/calendar`, creditCents }),
    };
  });
}

/** Host or admin puts someone in an open seat, with a reason. */
export async function addToTable(formData: FormData) {
  const id = String(formData.get("game_id"));
  const back = `/games/${id}`;
  const { supabase, user } = await authed(back);
  const person = String(formData.get("person") ?? "");
  const reason = String(formData.get("add_reason") ?? "");
  if (!isUserId(person)) return fail(back, "Pick who to add.");
  if (!isAddReason(reason)) return fail(back, "Pick a reason for adding them.");
  const { data, error } = await supabase.rpc("host_add_player", {
    g: id, person, why: reason, why_note: String(formData.get("note") ?? "").trim().slice(0, 300) || null,
  });
  if (error) return fail(back, error.message);
  await tellAdded(id, person, user.id, data === "held");
  refresh(id);
  redirect(`${back}?seat=${data === "held" ? "held" : "added"}`);
}

/** Host or admin changes who is in a seat: removes them, or puts someone else in their place. */
export async function editSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const back = `/games/${id}`;
  const { supabase, user } = await authed(back);
  const current = String(formData.get("current") ?? "");
  const replacement = String(formData.get("replacement") ?? "");
  const removeReason = String(formData.get("remove_reason") ?? "");
  const addReason = String(formData.get("add_reason") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  if (!isUserId(current)) return fail(back, "That seat wasn't found.");
  if (!isRemoveReason(removeReason)) return fail(back, "Pick a reason for taking them out of the seat.");
  if (replacement && !isUserId(replacement)) return fail(back, "Pick who should have the seat.");
  if (replacement && !isAddReason(addReason)) return fail(back, "Pick a reason for adding the new person.");

  // What they paid decides their credit; read it before the seat is emptied.
  const paid = (await getSeatDetails(id)).get(current)?.paidCents ?? null;
  const { data, error } = replacement
    ? await supabase.rpc("host_swap_player", { g: id, old_person: current, new_person: replacement, remove_why: removeReason, add_why: addReason, why_note: note })
    : await supabase.rpc("host_remove_player", { g: id, person: current, why: removeReason, why_note: note });
  if (error) return fail(back, error.message);
  await tellRemoved(id, current, user.id, paid && paid > 0 ? paid : null);
  if (replacement) await tellAdded(id, replacement, user.id, data === "held");
  refresh(id);
  redirect(`${back}?seat=${replacement ? (data === "held" ? "held" : "swapped") : "removed"}`);
}

/** A player gives up their seat. It opens straight away; a paid seat becomes a credit. */
export async function giveUpSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  const { data, error } = await supabase.rpc("give_up_seat", { g: id });
  if (error) return fail(`/games/${id}`, error.message);
  await tellHost(id, user.id, false);
  refresh(id);
  redirect(`/games/${id}?gaveup=${typeof data === "number" ? data : 0}`);
}

/** A player takes back the seat they gave up, while it's still open. */
export async function takeBackSeat(formData: FormData) {
  const id = String(formData.get("game_id"));
  const { supabase, user } = await authed(`/games/${id}`);
  const { error } = await supabase.rpc("take_back_seat", { g: id });
  if (error) return fail(`/games/${id}`, error.message);
  await tellHost(id, user.id, true);
  refresh(id);
  redirect(`/games/${id}?tookback=1`);
}

/** Leaving one of the old tables posted before the calendar. */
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

/** "Get my free membership" on the Membership page, while the admin's free membership offer runs. */
export async function claimFreeMembership() {
  const { supabase } = await authed("/membership");
  const { data, error } = await supabase.rpc("claim_free_membership");
  if (error) {
    console.error("free membership claim failed:", error.message);
    return fail("/membership", "We couldn't set up your free membership just now. Please contact the club.");
  }
  if (!data) return fail("/membership", "The free membership offer has ended, or your account can't take it. Please contact the club.");
  revalidatePath("/membership");
  revalidatePath("/calendar");
  redirect("/membership?free=1");
}
