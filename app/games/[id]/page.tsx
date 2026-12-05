import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelTable, leaveSeat, logLadderScores, moveTable, takeSeat, updateTable } from "@/app/actions";
import CopyLink from "@/components/CopyLink";
import ScoreForm from "@/components/ScoreForm";
import { clubDate, fmtDay, fmtTime, type Session } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getGame, getInviteToken, getReservations, getUser } from "@/lib/data";
import { canLogScores, describeGame, seasonFor, type LoggedSession } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";
import { isMember, memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";
import { CHANGE_CUTOFF_HOURS, canChangeTable, inviteUrl } from "@/lib/reservations";
import { siteBase } from "@/lib/site";
import { fmtWhen } from "@/lib/time";
import { SKILL_LABEL, STYLE_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

type Search = { error?: string; reserved?: string; saved?: string; moved?: string; scored?: string };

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
  const { error, reserved, saved, moved, scored } = await searchParams;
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

  // Ladder: once a full calendar table has been played, one of its players logs the 4 games.
  const ladder = getLadderStore();
  const playedOn = clubDate(new Date(game.starts_at));
  // A missing ladder table (SQL not run yet) must not break the table page.
  const seasons = ladder && fromCalendar ? await ladder.seasons().catch(() => []) : [];
  const ladderSeason = seasonFor(seasons, playedOn);
  const logged = ladder && ladderSeason ? await ladder.sessionForGame(game.id).catch(() => null) : null;
  const scoring = user && ladderSeason && !logged
    ? canLogScores({
        table: { sessionId: game.session_id, status: game.status, startsAt: game.starts_at, playerIds: game.players.map((p) => p.user_id) },
        userId: user.id, playedOn, seasons, alreadyLogged: false, now,
      })
    : null;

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
        {reserved && <p className="notice notice-info" role="status">Your table is reserved. Copy the invite link below and send it to the friends you want to play with. Changed your mind? Use <strong>Cancel my table</strong> further down.</p>}
        {saved && <p className="notice notice-info" role="status">Table updated.</p>}
        {moved && <p className="notice notice-info" role="status">Table moved. Everyone at it moved with it.</p>}
        {scored && <p className="notice notice-info" role="status">Scores saved. <Link href="/ladder">See where everyone stands →</Link></p>}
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

        {ladderSeason && (logged || seated) && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>{ladderSeason.name} ladder</h3>
            {logged ? (
              <LoggedScores session={logged} />
            ) : scoring?.ok ? (
              <>
                <p className="muted small" style={{ margin: 0 }}>Log the 4 games you played. The site works out everyone's points and updates the ladder. Only one of you needs to do this.</p>
                <ScoreForm action={logLadderScores} players={game.players.map((p) => ({ userId: p.user_id, name: p.name }))}
                  hidden={{ game_id: game.id }} submitLabel="Save scores" />
              </>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>
                {scoring && !scoring.ok && /started/.test(scoring.reason)
                  ? "This table counts for the ladder. Once you've played your 4 games, log them here."
                  : scoring && !scoring.ok ? scoring.reason : null}
              </p>
            )}
          </div>
        )}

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

function LoggedScores({ session }: { session: LoggedSession }) {
  const names = session.players.map((p) => p.name);
  const order = session.players.map((p, i) => ({ ...p, points: session.points[i] })).sort((a, b) => b.points - a.points);
  return (
    <>
      <ul className="ladder">
        {order.map((p) => (
          <li key={p.userId} className="rung" style={{ gridTemplateColumns: "1fr auto" }}>
            <span className="name">{p.name}</span>
            <span className={`record ${p.points > 0 ? "pts-up" : p.points < 0 ? "pts-down" : ""}`}>{p.points > 0 ? "+" : ""}{p.points} pts</span>
          </li>
        ))}
      </ul>
      <ol className="small muted" style={{ margin: 0, paddingLeft: 20 }}>
        {session.games.map((g, i) => <li key={i}>{describeGame(g, names)}</li>)}
      </ol>
      <p className="muted small" style={{ margin: 0 }}>Something wrong? <Link href="/contact">Ask the club</Link> to fix it.</p>
    </>
  );
}
