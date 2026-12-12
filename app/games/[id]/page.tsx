import Link from "next/link";
import { notFound } from "next/navigation";
import { addToTable, askToJoin, cancelTable, decideRequest, editSeat, giveUpSeat, leaveSeat, logLadderScores, moveTable, takeBackSeat, takeSeat, updateTable, withdrawRequest } from "@/app/actions";
import CopyLink from "@/components/CopyLink";
import ScoreForm from "@/components/ScoreForm";
import { clubDate, fmtDay, fmtTime, hasSeats, type Session } from "@/lib/calendar";
import { getCalendarStore } from "@/lib/calendar-store";
import { getGame, getInviteToken, getMyCredits, getPeople, getReservations, getSeatChanges, getSeatDetails, getSeatsTaken, getTableRequests, getUser, type SeatDetail } from "@/lib/data";
import { canLogScores, describeGame, seasonFor, type LoggedSession } from "@/lib/ladder";
import { getLadderStore } from "@/lib/ladder-store";
import { isMember, memberStanding } from "@/lib/members";
import { getMembershipStore } from "@/lib/payments/memberships";
import { CHANGE_CUTOFF_HOURS, canChangeTable, inviteUrl } from "@/lib/reservations";
import { siteBase } from "@/lib/site";
import { formatPrice } from "@/lib/payments/catalog";
import { askState, type AskState, type TableRequest } from "@/lib/table-requests";
import { ADD_REASONS, ADD_REASON_SHORT, REMOVE_REASONS, canTakeBack, describeChange, giveUpNote, isAddReason, type SeatChange } from "@/lib/seats";
import { fmtWhen } from "@/lib/time";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";
import { SKILL_LABEL, STYLE_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

type Search = { error?: string; reserved?: string; saved?: string; moved?: string; scored?: string; asked?: string; held?: string; withdrawn?: string; answered?: string; checkout?: string; seat?: string; gaveup?: string; tookback?: string };

/** Open-play sessions from now to 8 weeks ahead that still have a free table. */
async function movableSessions(currentSession: string | null | undefined, now: Date): Promise<Session[]> {
  const store = getCalendarStore();
  if (!store) return [];
  const from = now;
  const open = (await store.between(from, new Date(now.getTime() + 56 * 86400000)))
    .filter((s) => hasSeats(s.kind) && s.status === "scheduled" && s.startsAt > from.toISOString() && s.id !== currentSession);
  const taken = await getReservations(open.map((s) => s.id));
  return open.filter((s) => (taken.get(s.id)?.length ?? 0) < s.tables);
}

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const { error, reserved, saved, moved, scored, asked, held: heldNotice, withdrawn, answered, checkout, seat: seatNotice, gaveup, tookback } = await searchParams;
  const [game, user] = await Promise.all([getGame(id), getUser()]);
  if (!game) notFound();

  const now = new Date();
  const [taken, requests] = await Promise.all([getSeatsTaken(game), user ? getTableRequests(game.id) : Promise.resolve([] as TableRequest[])]);
  const isHost = user?.id === game.host_id;
  // The table's host and admins manage seats and the date/time.
  const canManage = !!user && (isHost || !!user.profile?.is_admin);
  const seated = !!user && game.players.some((p) => p.user_id === user.id);
  const full = taken >= game.seats;
  const open = game.status === "open";
  const fromCalendar = !!game.session_id;
  const started = new Date(game.starts_at) <= now;
  // Changing the date/time works right up until the table starts; cancelling still closes 24 hours before.
  const movable = canManage && open && fromCalendar && !started;
  const cancellable = isHost && open && canChangeTable(game.starts_at, now);
  const [seatDetails, changes, people, credits] = await Promise.all([
    user ? getSeatDetails(game.id) : Promise.resolve(new Map<string, SeatDetail>()),
    user ? getSeatChanges(game.id) : Promise.resolve([] as SeatChange[]),
    canManage && open ? getPeople() : Promise.resolve([]),
    user ? getMyCredits(user.id) : Promise.resolve([]),
  ]);
  const takeBack = !!user && !seated && fromCalendar &&
    canTakeBack(changes.filter((c) => c.userId === user.id), { full, open, started });
  const seatedIds = new Set(game.players.map((p) => p.user_id));
  const addable = people.filter((p) => !seatedIds.has(p.id));
  // Requests: the host sees everyone's; anyone else sees only their own.
  const held = requests.filter((r) => r.status === "accepted");
  const waiting = requests.filter((r) => r.status === "pending");
  const ask = user && !seated && !canManage && !takeBack && fromCalendar
    ? askState(requests.filter((r) => r.userId === user.id), { full, rejected: user.profile?.member_status === "rejected" })
    : null;

  const store = getMembershipStore();
  const member = !!user && isMember(memberStanding(user.profile?.member_status, store ? await store.get(user.id) : null, now));
  const session = fromCalendar ? await getCalendarStore()?.get(game.session_id!) : null;
  const token = isHost && open ? await getInviteToken(game.id) : null;
  const moves = movable ? await movableSessions(game.session_id, now) : [];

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
        {game.host?.display_name && <p className="muted small" style={{ marginTop: -8 }}>Hosted by {game.host.display_name}</p>}
        <div className="badges">
          {!fromCalendar && <span className="badge">{STYLE_LABEL[game.style]}</span>}
          {!fromCalendar && <span className="badge badge-jade">{SKILL_LABEL[game.skill]}</span>}
          <span className="badge badge-pink">{!open ? "Cancelled" : full ? "Table full" : `${game.seats - taken} seat${game.seats - taken > 1 ? "s" : ""} open`}</span>
        </div>
        {reserved && <p className="notice notice-info" role="status">Your table is set up{seated ? ", and you have a seat" : `, and all ${game.seats} seats are open. Playing yourself? Press Take a seat myself below`}. Other players can now see the table on the calendar and take a seat straight away. You can also copy the invite link below and send it to friends, or add people yourself under Manage seats. Changed your mind? Use <strong>Cancel my table</strong> further down.</p>}
        {seatNotice === "taken" && <p className="notice notice-info" role="status">You have a seat. See you at the table!</p>}
        {seatNotice === "added" && <p className="notice notice-info" role="status">Added. They have a seat now.</p>}
        {seatNotice === "held" && <p className="notice notice-info" role="status">Seat saved. We've emailed them to pay the drop-in fee online; they're seated once they pay.</p>}
        {seatNotice === "swapped" && <p className="notice notice-info" role="status">Seat changed.</p>}
        {seatNotice === "removed" && <p className="notice notice-info" role="status">Removed. The seat is open again.</p>}
        {gaveup !== undefined && <p className="notice notice-info" role="status">You gave up your seat, and it's open for someone else now.{Number(gaveup) > 0 ? ` You have a ${formatPrice(Number(gaveup))} credit for your next drop-in seat.` : ""} Changed your mind? You can take it back below while it's still open.</p>}
        {tookback && <p className="notice notice-info" role="status">You have your seat back.</p>}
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
            <p className="muted small" style={{ margin: 0 }}>Send this to the friends you want at your table: no need to accept them. Members take a seat straight away. Anyone else with a Club Mahj account gets a held seat and pays the drop-in fee to take it. Anyone can also take an open seat straight from the calendar.</p>
            <CopyLink url={inviteUrl(siteBase(), token)} />
          </div>
        )}

        {canManage && open && (waiting.length > 0 || held.length > 0) && (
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
              const h = p || !canManage ? undefined : held[i - game.players.length];
              const detail = p && canManage ? seatDetails.get(p.user_id) : undefined;
              const isHeld = !p && i < taken;
              return (
                <li key={i} className="rung" style={{ gridTemplateColumns: "44px 1fr auto" }}>
                  <span className="rank">{i + 1}</span>
                  <span className="name" style={p ? undefined : { color: "var(--muted)", fontWeight: 400 }}>
                    {p ? p.name : isHeld ? h ? `${h.name} (waiting for drop-in fee)` : "Held for a new player" : "Open seat"}
                    {canManage && open && p && (
                      <SeatEditor gameId={game.id} current={p} people={addable} />
                    )}
                  </span>
                  <span className="badges" style={{ margin: 0 }}>
                    {p?.user_id === game.host_id && <span className="badge badge-pink">Host</span>}
                    {detail?.addReason && isAddReason(detail.addReason) && <span className="badge">{ADD_REASON_SHORT[detail.addReason]}</span>}
                    {detail && !detail.addReason && (detail.paidCents ?? 0) > 0 && <span className="badge">Paid {formatPrice(detail.paidCents!)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>

          {open && (
            <div className="actions">
              {!user ? (
                fromCalendar ? (
                  <>
                    <Link className="btn btn-primary" href={`/signin?returnTo=/games/${game.id}`}>Sign in to take a seat</Link>
                    <Link className="btn btn-ghost" href={`/join?returnTo=${encodeURIComponent(`/games/${game.id}`)}`}>Create an account</Link>
                  </>
                ) : <Link className="btn btn-primary" href={`/signin?returnTo=/games/${game.id}`}>Sign in</Link>
              ) : seated ? (
                fromCalendar ? (
                  !started && (
                    <form action={giveUpSeat} className="stack">
                      <p className="muted small" style={{ margin: 0 }}>{giveUpNote(seatDetails.get(user.id)?.paidCents)}</p>
                      <input type="hidden" name="game_id" value={game.id} />
                      <div><button className="btn btn-ghost" type="submit">Give up my seat</button></div>
                    </form>
                  )
                ) : !isHost && (
                  <form action={leaveSeat}>
                    <input type="hidden" name="game_id" value={game.id} />
                    <button className="btn btn-ghost" type="submit">Give up my seat</button>
                  </form>
                )
              ) : takeBack ? (
                <form action={takeBackSeat} className="stack">
                  <p style={{ margin: 0 }}>You gave up your seat here. It's still open, so you can take it back.</p>
                  <input type="hidden" name="game_id" value={game.id} />
                  <div><button className="btn btn-primary" type="submit">Take my seat back</button></div>
                </form>
              ) : canManage && fromCalendar ? (
                !started && (
                  <form action={addToTable}>
                    <input type="hidden" name="game_id" value={game.id} />
                    <input type="hidden" name="person" value={user.id} />
                    <input type="hidden" name="add_reason" value={member ? "member" : "staff"} />
                    <button className="btn btn-primary" type="submit" disabled={full}>{full ? "Table full" : "Take a seat myself"}</button>
                  </form>
                )
              ) : ask && (ask.kind === "ask" || ask.kind === "pending" || ask.kind === "declined" || ask.kind === "full") ? (
                <TakeSeat gameId={game.id} full={full} started={started}
                  free={member || !!signupOffer(await getSignupSettings(), now).freeUntil} credits={credits.length} />
              ) : ask ? (
                <AskToJoin state={ask} gameId={game.id} started={started} member={member || !!signupOffer(await getSignupSettings(), now).freeUntil} credits={credits.length} />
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

        {canManage && open && fromCalendar && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Manage seats</h3>
            {full ? (
              <p className="muted small" style={{ margin: 0 }}>Every seat is taken. To change who's in a seat, use <strong>Change</strong> next to their name.</p>
            ) : (
              <form action={addToTable} className="stack">
                <input type="hidden" name="game_id" value={game.id} />
                <p className="muted small" style={{ margin: 0 }}>Add someone to an open seat without going through a request or the invite link. They need a Club Mahj account, and we'll email them.</p>
                <div className="row-2">
                  <label>Who<PersonSelect name="person" people={addable} /></label>
                  <label>Why<ReasonSelect name="add_reason" reasons={ADD_REASONS} /></label>
                </div>
                <label>Note (optional)<input name="note" maxLength={300} placeholder="e.g. paid cash at the front desk" /></label>
                <div><button className="btn btn-primary btn-sm" type="submit">Add to the table</button></div>
              </form>
            )}
            {changes.length > 0 && (
              <details>
                <summary className="small">Seat history ({changes.length})</summary>
                <ul className="small muted" style={{ paddingLeft: 18, marginBottom: 0 }}>
                  {changes.map((c) => <li key={c.id}>{fmtWhen(c.createdAt)}: {describeChange(c)}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}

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

        {canManage && open && (
          <div className="card" style={{ marginTop: 16, display: "grid", gap: 14 }}>
            <h3 style={{ margin: 0 }}>{isHost ? "Manage your table" : "Manage this table"}</h3>
            <form className="stack" action={updateTable}>
              <input type="hidden" name="game_id" value={game.id} />
              <label>Table name<input name="title" required maxLength={80} defaultValue={game.title} /></label>
              <label>Note for your table (optional)<textarea name="notes" maxLength={500} defaultValue={game.notes ?? ""} /></label>
              <button className="btn btn-ghost btn-sm" type="submit">Save</button>
            </form>
            {fromCalendar && (
              movable ? (
                moves.length > 0 ? (
                  <form action={moveTable} className="stack">
                    <label>Change the date/time
                      <div className="inline-fields">
                        <select name="session_id" aria-label="Move to">
                          {moves.map((s) => (
                            <option key={s.id} value={s.id}>{fmtDay(clubDate(new Date(s.startsAt)))}, {fmtTime(s.startsAt)}–{fmtTime(s.endsAt)}</option>
                          ))}
                        </select>
                        <button className="btn btn-ghost btn-sm" type="submit">Move the table</button>
                      </div>
                    </label>
                    <p className="muted small" style={{ margin: 0 }}>Everyone at the table moves with it, and we email them the new time. You can do this right up until the table starts.</p>
                  </form>
                ) : <p className="muted small" style={{ margin: 0 }}>No other open play has a free table to move to right now.</p>
              ) : started && <p className="muted small" style={{ margin: 0 }}>This table has started, so its date/time can't be changed.</p>
            )}
            {isHost && (
              cancellable ? (
                <>
                  <form action={cancelTable}>
                    <input type="hidden" name="game_id" value={game.id} />
                    <button className="btn btn-danger btn-sm" type="submit">Cancel my table</button>
                  </form>
                  <p className="muted small" style={{ margin: 0 }}>You can cancel until {CHANGE_CUTOFF_HOURS} hours before it starts.</p>
                </>
              ) : (
                <p className="muted small" style={{ margin: 0 }}>It's less than {CHANGE_CUTOFF_HOURS} hours until this table, so it can't be cancelled online. Please contact the club.</p>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** What someone who isn't at a calendar table can do: ask to join, wait, pay, or why they can't. */
/** One tap and you're seated (or, for a non-member with a drop-in fee, your seat is held to pay for). */
function TakeSeat({ gameId, full, started, free, credits }: { gameId: string; full: boolean; started: boolean; free: boolean; credits: number }) {
  if (started) return <p className="muted small" style={{ margin: 0 }}>This table has already started.</p>;
  if (full) return <p className="muted small" style={{ margin: 0 }}>This table is full. Try another table on the calendar.</p>;
  return (
    <form action={takeSeat} className="stack">
      <input type="hidden" name="game_id" value={gameId} />
      <div><button className="btn btn-primary" type="submit">Take a seat</button></div>
      <p className="muted small" style={{ margin: 0 }}>
        {free ? "You're seated straight away. Open play is free for members."
          : credits > 0 ? "You're seated straight away using your seat credit."
          : "Your seat is held straight away. Pay the drop-in fee on the next screen to keep it."}
      </p>
    </form>
  );
}

function AskToJoin({ state, gameId, started, member, credits }: { state: AskState; gameId: string; started: boolean; member: boolean; credits: number }) {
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
              : credits > 0
                ? "The host gets an email and accepts or declines here. You have a seat credit, so if they accept, it's used and you're seated straight away."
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

function PersonSelect({ name, people, optional }: { name: string; people: { id: string; name: string }[]; optional?: string }) {
  return (
    <select name={name} required={!optional} defaultValue="">
      <option value="" disabled={!optional}>{optional ?? "Pick someone"}</option>
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

function ReasonSelect({ name, reasons, required = true }: { name: string; reasons: Record<string, string>; required?: boolean }) {
  return (
    <select name={name} required={required} defaultValue="">
      <option value="" disabled={required}>{required ? "Pick a reason" : "—"}</option>
      {Object.entries(reasons).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
    </select>
  );
}

/** For the host and admins: take someone out of a seat, or put someone else in it. */
function SeatEditor({ gameId, current, people }: { gameId: string; current: { user_id: string; name: string }; people: { id: string; name: string }[] }) {
  return (
    <details style={{ fontWeight: 400 }}>
      <summary className="small">Change</summary>
      <form action={editSeat} className="stack" style={{ marginTop: 8 }}>
        <input type="hidden" name="game_id" value={gameId} />
        <input type="hidden" name="current" value={current.user_id} />
        <label>Why is {current.name} leaving this seat?<ReasonSelect name="remove_reason" reasons={REMOVE_REASONS} /></label>
        <label>Put someone else in the seat (optional)<PersonSelect name="replacement" people={people} optional="Nobody, leave it open" /></label>
        <label>Why are they being added? (only if you picked someone)<ReasonSelect name="add_reason" reasons={ADD_REASONS} required={false} /></label>
        <label>Note (optional)<input name="note" maxLength={300} /></label>
        <p className="muted small" style={{ margin: 0 }}>If {current.name} paid for this seat, they get a credit for their next drop-in seat. We'll email them.</p>
        <div><button className="btn btn-ghost btn-sm" type="submit">Save seat</button></div>
      </form>
    </details>
  );
}
