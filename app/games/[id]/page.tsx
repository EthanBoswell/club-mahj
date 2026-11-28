import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelTable, leaveSeat, moveTable, takeSeat, updateTable } from "@/app/actions";
import CopyLink from "@/components/CopyLink";
import { clubDate, fmtDay, fmtTime, type Session } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getGame, getInviteToken, getReservations, getUser } from "@/lib/data";
import { isMember, memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";
import { CHANGE_CUTOFF_HOURS, canChangeTable, inviteUrl } from "@/lib/reservations";
import { siteBase } from "@/lib/site";
import { fmtWhen } from "@/lib/time";
import { SKILL_LABEL, STYLE_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

type Search = { error?: string; reserved?: string; saved?: string; moved?: string };

/** Open-play sessions from 24 hours out to 8 weeks ahead that still have a free table. */
async function movableSessions(currentSession: string | null | undefined, now: Date): Promise<Session[]> {
  const store = getCalendarStore();
  if (!store) return [];
  const from = new Date(now.getTime() + CHANGE_CUTOFF_HOURS * 3600000);
  const open = (await store.between(from, new Date(now.getTime() + 56 * 86400000)))
    .filter((s) => s.kind === "open_play" && s.status === "scheduled" && s.startsAt > from.toISOString() && s.id !== currentSession);
  const taken = await getReservations(open.map((s) => s.id));
  return open.filter((s) => (taken.get(s.id)?.length ?? 0) < s.tables);
}

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const { error, reserved, saved, moved } = await searchParams;
  const [game, user] = await Promise.all([getGame(id), getUser()]);
  if (!game) notFound();

  const now = new Date();
  const taken = game.players.length;
  const isHost = user?.id === game.host_id;
  const seated = !!user && game.players.some((p) => p.user_id === user.id);
  const full = taken >= game.seats;
  const open = game.status === "open";
  const fromCalendar = !!game.session_id;
  const changeable = isHost && open && canChangeTable(game.starts_at, now);

  const store = getMembershipStore();
  const member = !!user && isMember(memberStanding(user.profile?.member_status, store ? await store.get(user.id) : null, now));
  const session = fromCalendar ? await getCalendarStore()?.get(game.session_id!) : null;
  const token = isHost && open ? await getInviteToken(game.id) : null;
  const moves = changeable && fromCalendar ? await movableSessions(game.session_id, now) : [];

  const when = session
    ? `${fmtDay(clubDate(new Date(session.startsAt)), { weekday: "long", month: "long", day: "numeric" })}, ${fmtTime(session.startsAt)}–${fmtTime(session.endsAt)} Eastern`
    : fmtWhen(game.starts_at);

  return (
    <section className="section">
      <div className="narrow" style={{ width: "min(720px, 100% - 32px)" }}>
        <Link href="/calendar" className="small">← Club calendar</Link>
        <h1 style={{ marginTop: 12 }}><span className="gold-text">{game.title}</span></h1>
        <p className="lede">{when} · {game.location_name}{game.city ? `, ${game.city}` : ""}</p>
        <div className="badges">
          {!fromCalendar && <span className="badge">{STYLE_LABEL[game.style]}</span>}
          {!fromCalendar && <span className="badge badge-jade">{SKILL_LABEL[game.skill]}</span>}
          <span className="badge badge-pink">{!open ? "Cancelled" : full ? "Table full" : `${game.seats - taken} seat${game.seats - taken > 1 ? "s" : ""} open`}</span>
        </div>
        {reserved && <p className="notice notice-info" role="status">Your table is reserved. Copy the invite link below and send it to the friends you want to play with.</p>}
        {saved && <p className="notice notice-info" role="status">Table updated.</p>}
        {moved && <p className="notice notice-info" role="status">Table moved. Everyone at it moved with it.</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {game.notes && <div className="card" style={{ margin: "16px 0" }}><p style={{ margin: 0 }}>{game.notes}</p></div>}

        {isHost && open && token && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Invite friends</h3>
            <p className="muted small" style={{ margin: 0 }}>Anyone with this link and an approved Club Mahj account can take a seat, member or not. Guests don't pay for open play.</p>
            <CopyLink url={inviteUrl(siteBase(), token)} />
          </div>
        )}

        <div className="card" style={{ marginTop: 16 }}>
          <h3>At the table</h3>
          <ul className="ladder" style={{ marginBottom: 16 }}>
            {Array.from({ length: game.seats }).map((_, i) => {
              const p = game.players[i];
              return (
                <li key={i} className="rung" style={{ gridTemplateColumns: "44px 1fr auto" }}>
                  <span className="rank">{i + 1}</span>
                  <span className="name" style={p ? undefined : { color: "var(--muted)", fontWeight: 400 }}>{p ? p.name : "Open seat"}</span>
                  {p?.user_id === game.host_id && <span className="badge badge-pink">Host</span>}
                </li>
              );
            })}
          </ul>

          {open && (
            <div className="actions">
              {!user ? (
                <Link className="btn btn-primary" href={`/signin?returnTo=/games/${game.id}`}>Sign in</Link>
              ) : seated ? (
                !isHost && (
                  <form action={leaveSeat}>
                    <input type="hidden" name="game_id" value={game.id} />
                    <button className="btn btn-ghost" type="submit">Give up my seat</button>
                  </form>
                )
              ) : member ? (
                <form action={takeSeat}>
                  <input type="hidden" name="game_id" value={game.id} />
                  <button className="btn btn-primary" type="submit" disabled={full}>{full ? "Table full" : "Take a seat"}</button>
                </form>
              ) : (
                <p className="muted small" style={{ margin: 0 }}>Members can take a seat here. Not a member? Ask the host for their invite link.</p>
              )}
            </div>
          )}
        </div>

        {isHost && open && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 14 }}>
            <h3 style={{ margin: 0 }}>Manage your table</h3>
            <form className="stack" action={updateTable}>
              <input type="hidden" name="game_id" value={game.id} />
              <label>Table name<input name="title" required maxLength={80} defaultValue={game.title} /></label>
              <label>Note for your table (optional)<textarea name="notes" maxLength={500} defaultValue={game.notes ?? ""} /></label>
              <button className="btn btn-ghost btn-sm" type="submit">Save</button>
            </form>
            {changeable ? (
              <>
                {fromCalendar && (
                  moves.length > 0 ? (
                    <form action={moveTable} className="inline-fields">
                      <input type="hidden" name="game_id" value={game.id} />
                      <select name="session_id" aria-label="Move to">
                        {moves.map((s) => (
                          <option key={s.id} value={s.id}>{fmtDay(clubDate(new Date(s.startsAt)))}, {fmtTime(s.startsAt)}–{fmtTime(s.endsAt)}</option>
                        ))}
                      </select>
                      <button className="btn btn-ghost btn-sm" type="submit">Move my table</button>
                    </form>
                  ) : <p className="muted small" style={{ margin: 0 }}>No other open play has a free table to move to right now.</p>
                )}
                <form action={cancelTable}>
                  <input type="hidden" name="game_id" value={game.id} />
                  <button className="btn btn-danger btn-sm" type="submit">Cancel my table</button>
                </form>
                <p className="muted small" style={{ margin: 0 }}>You can move or cancel until {CHANGE_CUTOFF_HOURS} hours before it starts.</p>
              </>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>It's less than {CHANGE_CUTOFF_HOURS} hours until this table, so it can't be moved or cancelled online. Please contact the club.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
