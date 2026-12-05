import Link from "next/link";
import { notFound } from "next/navigation";
import { askToJoin, cancelTable, decideRequest, leaveSeat, logLadderScores, moveTable, takeSeat, updateTable, withdrawRequest } from "@/app/actions";
import CopyLink from "@/components/CopyLink";
import ScoreForm from "@/components/ScoreForm";
import { clubDate, fmtDay, fmtTime, type Session } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getGame, getInviteToken, getReservations, getSeatsTaken, getTableRequests, getUser } from "@/lib/data";
import { canLogScores, describeGame, seasonFor, type LoggedSession } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";
import { isMember, memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";
import { CHANGE_CUTOFF_HOURS, canChangeTable, inviteUrl } from "@/lib/reservations";
import { siteBase } from "@/lib/site";
import { formatPrice } from "@/lib/payments/catalog";
import { askState, type AskState, type TableRequest } from "@/lib/table-requests";
import { fmtWhen } from "@/lib/time";
import { SKILL_LABEL, STYLE_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

type Search = { error?: string; reserved?: string; saved?: string; moved?: string; scored?: string; asked?: string; held?: string; withdrawn?: string; answered?: string; checkout?: string };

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
  const { error, reserved, saved, moved, scored, asked, held: heldNotice, withdrawn, answered, checkout } = await searchParams;
  const [game, user] = await Promise.all([getGame(id), getUser()]);
  if (!game) notFound();

  const now = new Date();
  const [taken, requests] = await Promise.all([getSeatsTaken(game), user ? getTableRequests(game.id) : Promise.resolve([] as TableRequest[])]);
  const isHost = user?.id === game.host_id;
  const seated = !!user && game.players.some((p) => p.user_id === user.id);
  const full = taken >= game.seats;
  const open = game.status === "open";
  const fromCalendar = !!game.session_id;
  const changeable = isHost && open && canChangeTable(game.starts_at, now);
  const started = new Date(game.starts_at) <= now;
  // Requests: the host sees everyone's; anyone else sees only their own.
  const held = requests.filter((r) => r.status === "accepted");
  const waiting = requests.filter((r) => r.status === "pending");
  const ask = user && !seated && fromCalendar
    ? askState(requests.filter((r) => r.userId === user.id), { full, rejected: user.profile?.member_status === "rejected" })
    : null;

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
        {reserved && <p className="notice notice-info" role="status">Your table is reserved. Other players can now see it on the calendar and ask to join; you'll get an email for each request. You can also copy the invite link below and send it to friends. Changed your mind? Use <strong>Cancel my table</strong> further down.</p>}
        {asked && <p className="notice notice-info" role="status">Request sent. We've emailed the host, and you'll get an email when they answer.</p>}
        {heldNotice && <p className="notice notice-info" role="status">Your seat is held. Pay the drop-in fee below to take it.</p>}
        {withdrawn && <p className="notice notice-info" role="status">Your request is withdrawn.</p>}
        {answered === "seated" && <p className="notice notice-info" role="status">Accepted. They're at your table now.</p>}
        {answered === "accepted" && <p className="notice notice-info" role="status">Accepted. Their seat is held until they pay the drop-in fee.</p>}
        {answered === "declined" && <p className="notice notice-info" role="status">Done. We've let them know.</p>}
        {checkout === "error" && <p className="notice notice-error" role="alert">We could not start your payment just now. Please try again in a moment.</p>}
        {checkout === "unavailable" && <p className="notice notice-info" role="status">Online payment isn't switched on yet. Please contact the club to pay your drop-in fee.</p>}
        {saved && <p className="notice notice-info" role="status">Table updated.</p>}
        {moved && <p className="notice notice-info" role="status">Table moved. Everyone at it moved with it.</p>}
        {scored && <p className="notice notice-info" role="status">Scores saved. <Link href="/ladder">See where everyone stands →</Link></p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {game.notes && <div className="card" style={{ margin: "16px 0" }}><p style={{ margin: 0 }}>{game.notes}</p></div>}

        {isHost && open && token && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Invite friends</h3>
            <p className="muted small" style={{ margin: 0 }}>Send this to the friends you want at your table: no need to accept them. Members take a seat straight away. Anyone else with a Club Mahj account gets a held seat and pays the drop-in fee to take it. People without the link ask to join and wait for you to accept.</p>
            <CopyLink url={inviteUrl(siteBase(), token)} />
          </div>
        )}

        {isHost && open && (waiting.length > 0 || held.length > 0) && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Asking to join</h3>
            {waiting.map((r) => (
              <div key={r.id} style={{ display: "grid", gap: 6 }}>
                <div><strong>{r.name}</strong>{r.note && <span className="muted"> · "{r.note}"</span>}</div>
                <form action={decideRequest} className="actions">
                  <input type="hidden" name="game_id" value={game.id} />
                  <input type="hidden" name="request_id" value={r.id} />
                  <button className="btn btn-primary btn-sm" type="submit" name="answer" value="accept" disabled={full || started}>Accept</button>
                  <button className="btn btn-ghost btn-sm" type="submit" name="answer" value="decline">Decline</button>
                </form>
              </div>
            ))}
            {held.map((r) => (
              <div key={r.id} style={{ display: "grid", gap: 6 }}>
                <div><strong>{r.name}</strong> <span className="muted small">· accepted, seat held until they pay the {formatPrice(r.feeCents ?? 0)} drop-in fee</span></div>
                <form action={decideRequest}>
                  <input type="hidden" name="game_id" value={game.id} />
                  <input type="hidden" name="request_id" value={r.id} />
                  <button className="btn btn-ghost btn-sm" type="submit" name="answer" value="decline">Let the seat go</button>
                </form>
              </div>
            ))}
            {full && waiting.length > 0 && <p className="muted small" style={{ margin: 0 }}>Your table is full, so you can only decline for now.</p>}
          </div>
        )}

        <div className="card" style={{ marginTop: 16 }}>
          <h3>At the table</h3>
          <ul className="ladder" style={{ marginBottom: 16 }}>
            {Array.from({ length: game.seats }).map((_, i) => {
              const p = game.players[i];
              const h = p || !isHost ? undefined : held[i - game.players.length];
              const isHeld = !p && i < taken;
              return (
                <li key={i} className="rung" style={{ gridTemplateColumns: "44px 1fr auto" }}>
                  <span className="rank">{i + 1}</span>
                  <span className="name" style={p ? undefined : { color: "var(--muted)", fontWeight: 400 }}>
                    {p ? p.name : isHeld ? h ? `${h.name} (waiting for drop-in fee)` : "Held for a new player" : "Open seat"}
                  </span>
                  {p?.user_id === game.host_id && <span className="badge badge-pink">Host</span>}
                </li>
              );
            })}
          </ul>

          {open && (
            <div className="actions">
              {!user ? (
                fromCalendar ? (
                  <>
                    <Link className="btn btn-primary" href={`/signin?returnTo=/games/${game.id}`}>Sign in to ask to join</Link>
                    <Link className="btn btn-ghost" href={`/join?returnTo=${encodeURIComponent(`/games/${game.id}`)}`}>Create an account</Link>
                  </>
                ) : <Link className="btn btn-primary" href={`/signin?returnTo=/games/${game.id}`}>Sign in</Link>
              ) : seated ? (
                !isHost && (
                  <form action={leaveSeat}>
                    <input type="hidden" name="game_id" value={game.id} />
                    <button className="btn btn-ghost" type="submit">Give up my seat</button>
                  </form>
                )
              ) : ask ? (
                <AskToJoin state={ask} gameId={game.id} started={started} member={member} />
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

/** What someone who isn't at a calendar table can do: ask to join, wait, pay, or why they can't. */
function AskToJoin({ state, gameId, started, member }: { state: AskState; gameId: string; started: boolean; member: boolean }) {
  const say = (text: string) => <p className="muted small" style={{ margin: 0 }}>{text}</p>;
  switch (state.kind) {
    case "ask":
      if (started) return say("This table has already started.");
      return (
        <form action={askToJoin} className="stack" style={{ width: "100%" }}>
          <input type="hidden" name="game_id" value={gameId} />
          <label>Note for the host (optional)<input name="note" maxLength={300} placeholder="Hi! I'd love to play." /></label>
          <p className="muted small" style={{ margin: 0 }}>
            {member
              ? "The host gets an email and accepts or declines here. Members play open play for free."
              : "The host gets an email and accepts or declines here. If they accept, you'll pay the open play drop-in fee to take your seat."}
          </p>
          <div><button className="btn btn-primary" type="submit">Ask to join</button></div>
        </form>
      );
    case "pending":
      return (
        <form action={withdrawRequest} className="stack">
          <p style={{ margin: 0 }}>You've asked to join. We'll email you when the host answers.</p>
          <input type="hidden" name="game_id" value={gameId} />
          <input type="hidden" name="request_id" value={state.requestId} />
          <div><button className="btn btn-ghost btn-sm" type="submit">Withdraw my request</button></div>
        </form>
      );
    case "pay":
      return (
        <div className="stack">
          <p style={{ margin: 0 }}>You're in! Your seat is held. Pay the {formatPrice(state.feeCents)} drop-in fee to take it.</p>
          <div className="actions">
            <form action="/api/table-fee" method="post">
              <input type="hidden" name="request_id" value={state.requestId} />
              <button className="btn btn-primary" type="submit" disabled={started}>Pay {formatPrice(state.feeCents)} with Clover</button>
            </form>
            <form action={withdrawRequest}>
              <input type="hidden" name="game_id" value={gameId} />
              <input type="hidden" name="request_id" value={state.requestId} />
              <button className="btn btn-ghost btn-sm" type="submit">I can't make it</button>
            </form>
          </div>
          {started && say("This table has already started, so the seat can't be paid for online.")}
        </div>
      );
    case "paid_not_seated":
      return say("We got your payment, but the table was full or cancelled by then. The club will refund you. Please contact us if you have questions.");
    case "declined":
      return say("The host can't fit you at this table. Try another table on the calendar.");
    case "full":
      return say("This table is full. Try another table on the calendar.");
    case "rejected":
      return say("Your account wasn't approved, so you can't join tables. Please contact the club.");
  }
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
