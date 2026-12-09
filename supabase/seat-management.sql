-- Club Mahj: hosts manage seats, seat credits, and giving up a seat. Run once in Supabase -> SQL
-- Editor, after invite-fee.sql.
--
-- What changes:
--   * Reserving a table no longer puts the host (or an admin) in a seat. All 4 seats stay open for
--     players. A host who wants to play adds themselves from Manage seats.
--   * Admins can reserve a table without a membership, and more than one table per session.
--   * The table's host, and any admin, can add someone to a seat, remove someone, or swap who is in a
--     seat. Each change records a reason (paid in person, comp, host's guest, no-show, ...), kept in
--     seat_changes.
--   * Anyone with a seat can give it up before the table starts. The seat opens straight away. If they
--     paid for it, they get a credit for one drop-in seat (no refund). While the seat is still open they
--     can take it back. The host is emailed (by the site).
--   * A credit is used automatically the next time they'd pay a drop-in fee.
--   * Hosts and admins can move a table to another session (change its date/time) even inside the
--     last 24 hours, up until it starts. Cancelling still closes 24 hours before.

-- ============ SEATS ============
-- paid_cents: what was paid for this seat (null or 0 = free). It decides the credit if they give it up.
-- added_by / add_reason: set when a host or admin seated them by hand.
alter table public.game_players
  add column if not exists paid_cents int check (paid_cents >= 0),
  add column if not exists added_by uuid references public.profiles(id) on delete set null,
  add column if not exists add_reason text;

-- Who sits where stays public; what someone paid and why they were added is for the table's host,
-- admins and the person themselves (through table_seat_details below).
revoke select on public.game_players from anon, authenticated;
grant select (game_id, user_id, joined_at) on public.game_players to anon, authenticated;

-- ============ CREDITS ============
-- One row = credit for one drop-in seat, worth what they paid (kept for the club's records).
create table if not exists public.seat_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents int not null check (amount_cents >= 0),
  from_game_id uuid references public.games(id) on delete set null,
  reason text not null check (reason in ('gave_up_seat','removed_by_host')),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_game_id uuid references public.games(id) on delete set null
);
create index if not exists seat_credits_open on public.seat_credits (user_id, created_at) where used_at is null;
alter table public.seat_credits enable row level security;
drop policy if exists "own or admin reads credits" on public.seat_credits;
create policy "own or admin reads credits" on public.seat_credits for select
  using (auth.uid() = user_id or public.is_admin());

-- ============ CHANGE LOG ============
create table if not exists public.seat_changes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('added','removed','gave_up','took_back')),
  reason text,
  note text check (char_length(note) <= 300),
  by_user uuid references public.profiles(id) on delete set null,
  credit_id uuid references public.seat_credits(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists seat_changes_game on public.seat_changes (game_id, created_at);
alter table public.seat_changes enable row level security;
drop policy if exists "host, admin or the player reads seat changes" on public.seat_changes;
create policy "host, admin or the player reads seat changes" on public.seat_changes for select using (
  auth.uid() = user_id or public.is_admin()
  or exists (select 1 from public.games g where g.id = game_id and g.host_id = auth.uid())
);

-- Admins see every request to join (hosts and the person already do).
drop policy if exists "admins read requests" on public.table_requests;
create policy "admins read requests" on public.table_requests for select using (public.is_admin());

-- ============ HELPERS ============
-- The table's host or an admin.
create or replace function public.can_manage_table(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.is_admin() or exists (select 1 from public.games where id = g and host_id = auth.uid()));
$$;
grant execute on function public.can_manage_table(uuid) to authenticated;

-- Seat details: the host and admins see everyone's, anyone else only their own.
create or replace function public.table_seat_details(g uuid)
returns table (user_id uuid, paid_cents int, added_by uuid, add_reason text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.paid_cents, p.added_by, p.add_reason from public.game_players p
   where p.game_id = g and (public.can_manage_table(g) or p.user_id = auth.uid());
$$;
grant execute on function public.table_seat_details(uuid) to authenticated;

-- Uses the person's oldest unused credit on this table. Returns its value, or null if they have none.
create or replace function public.use_seat_credit(uid uuid, g uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.seat_credits;
begin
  select * into c from public.seat_credits where user_id = uid and used_at is null
   order by created_at limit 1 for update skip locked;
  if c.id is null then return null; end if;
  update public.seat_credits set used_at = now(), used_game_id = g where id = c.id;
  return c.amount_cents;
end $$;
revoke execute on function public.use_seat_credit(uuid, uuid) from public, anon, authenticated;

-- Empties a seat. A paid seat turns into a credit. Returns the credit's id (null if the seat was free).
create or replace function public.free_seat(g uuid, uid uuid, credit_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare paid int; cid uuid;
begin
  delete from public.game_players where game_id = g and user_id = uid returning paid_cents into paid;
  if not found then raise exception 'That person isn''t at this table'; end if;
  if coalesce(paid, 0) > 0 then
    insert into public.seat_credits (user_id, amount_cents, from_game_id, reason)
    values (uid, paid, g, credit_reason) returning id into cid;
  end if;
  return cid;
end $$;
revoke execute on function public.free_seat(uuid, uuid, text) from public, anon, authenticated;

-- ============ NOBODY IS SEATED AUTOMATICALLY ============
-- Calendar tables start with every seat open. Old tables posted before the calendar keep the host seat.
create or replace function public.game_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.session_id is null then
    insert into public.game_players (game_id, user_id) values (new.id, new.host_id);
  end if;
  return new;
end $$;

-- ============ RESERVING (admins too) ============
create or replace function public.claim_open_table(s uuid) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare sess public.sessions;
begin
  select * into sess from public.sessions where id = s for update;
  if sess.id is null or sess.status <> 'scheduled' or sess.kind <> 'open_play' then
    raise exception 'That session is not open for reservations'; end if;
  if sess.starts_at <= now() then raise exception 'That session has already started'; end if;
  if public.open_tables_left(s) < 1 then raise exception 'All tables for that session are reserved'; end if;
  -- Admins set up as many tables as the session has; members hold one each.
  if not public.is_admin() and exists (select 1 from public.games where session_id = s and host_id = auth.uid() and status = 'open') then
    raise exception 'You already have a table reserved for that session'; end if;
  return sess;
end $$;
revoke execute on function public.claim_open_table(uuid) from public, anon, authenticated;

create or replace function public.reserve_table(s uuid, table_title text default null, table_notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sess public.sessions; new_id uuid; host_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_member() and not public.is_admin() then raise exception 'Only members can reserve a table'; end if;
  sess := public.claim_open_table(s);
  select display_name into host_name from public.profiles where id = auth.uid();
  insert into public.games (host_id, title, starts_at, location_name, seats, notes, session_id, style, skill)
  values (auth.uid(), coalesce(nullif(trim(table_title), ''), host_name || '''s table'), sess.starts_at,
          'Club Mahj', 4, nullif(trim(table_notes), ''), s, 'american', 'any')
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.update_table(g uuid, table_title text, table_notes text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(table_title), '') = '' then raise exception 'Give the table a name'; end if;
  if not public.can_manage_table(g) then raise exception 'Table not found'; end if;
  update public.games set title = left(trim(table_title), 80), notes = nullif(trim(table_notes), '')
   where id = g and status = 'open';
  if not found then raise exception 'Table not found'; end if;
end $$;

-- ============ CHANGING THE DATE/TIME ============
-- Moves the table and everyone at it to another open session. Allowed right up until the table starts
-- (no 24-hour limit any more). Cancelling keeps its 24-hour limit (cancel_table is unchanged).
create or replace function public.move_table(g uuid, s uuid) returns void
language plpgsql security definer set search_path = public as $$
declare game public.games; sess public.sessions;
begin
  if not public.can_manage_table(g) then raise exception 'Table not found'; end if;
  select * into game from public.games where id = g and status = 'open' for update;
  if game.id is null then raise exception 'Table not found'; end if;
  if game.session_id = s then return; end if;
  if game.starts_at <= now() then raise exception 'This table has already started, so it can''t be moved'; end if;
  sess := public.claim_open_table(s);
  update public.games set session_id = s, starts_at = sess.starts_at where id = g;
end $$;

-- ============ HOSTS ADD, REMOVE AND SWAP PLAYERS ============
-- Reasons for adding someone by hand:
--   member         a member, free like any open play seat
--   paid_in_person paid the drop-in fee at the club (counts as paid: a credit if they give it up)
--   pay_online     hold their seat until they pay the drop-in fee online (members are just seated)
--   host_guest     the host's guest, free
--   comp           comped by the club, free
--   makeup         make-up for a cancelled game, free
--   staff          club staff or a teacher, free
--   other          anything else; say why in the note
-- Returns 'seated', or 'held' when they still have to pay online.
create or replace function public.host_add_player(g uuid, person uuid, why text, why_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare game public.games; fee int; paid int; credit int; note_txt text := nullif(left(trim(why_note), 300), '');
begin
  if not public.can_manage_table(g) then raise exception 'Only the table''s host or an admin can do that'; end if;
  select * into game from public.games where id = g for update;
  if game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if why is null or why not in ('member','paid_in_person','pay_online','host_guest','comp','makeup','staff','other') then
    raise exception 'Pick a reason for adding them'; end if;
  if why = 'other' and note_txt is null then raise exception 'Say why you''re adding them in the note'; end if;
  if not exists (select 1 from public.profiles where id = person) then raise exception 'That person wasn''t found'; end if;
  if (select member_status from public.profiles where id = person) = 'rejected' and not public.is_admin() then
    raise exception 'That account wasn''t approved by the club. Ask an admin.'; end if;
  if exists (select 1 from public.game_players where game_id = g and user_id = person) then
    raise exception 'They already have a seat at this table'; end if;
  if why = 'member' and not public.is_member(person) then
    raise exception 'They aren''t a paid-up member. Pick another reason, like paid in person or pay online.'; end if;
  if public.seats_taken(g, person) >= game.seats then raise exception 'This table is full'; end if;

  fee := coalesce((select drop_in_fee_cents from public.club_settings limit 1), 1000);

  if why = 'pay_online' and not public.is_member(person) and fee > 0 then
    credit := public.use_seat_credit(person, g);
    if credit is null then
      -- Hold the seat the same way an accepted request does; they pay from the table page.
      update public.table_requests set status = 'accepted', decided_at = now(), fee_cents = fee
       where game_id = g and user_id = person and status in ('pending','accepted');
      if not found then
        insert into public.table_requests (game_id, user_id, note, status, decided_at, fee_cents)
        values (g, person, 'Added by the host', 'accepted', now(), fee);
      end if;
      insert into public.seat_changes (game_id, user_id, action, reason, note, by_user)
      values (g, person, 'added', why, note_txt, auth.uid());
      return 'held';
    end if;
    paid := credit;
  elsif why = 'paid_in_person' then
    paid := fee;
  end if;

  insert into public.game_players (game_id, user_id, paid_cents, added_by, add_reason)
  values (g, person, paid, auth.uid(), why);
  -- Anything they'd asked for is settled now.
  update public.table_requests set status = 'seated', decided_at = now()
   where game_id = g and user_id = person and status in ('pending','accepted');
  insert into public.seat_changes (game_id, user_id, action, reason, note, by_user)
  values (g, person, 'added', why, note_txt, auth.uid());
  return 'seated';
end $$;

-- Reasons for removing someone: their_request, no_show, moved, mistake, other (needs a note).
-- A paid seat becomes a credit for them. Also lets go of a seat held for someone who hasn't paid yet.
-- Returns 'credited' when they got a credit, otherwise 'removed'.
create or replace function public.host_remove_player(g uuid, person uuid, why text, why_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare game public.games; cid uuid; note_txt text := nullif(left(trim(why_note), 300), '');
begin
  if not public.can_manage_table(g) then raise exception 'Only the table''s host or an admin can do that'; end if;
  select * into game from public.games where id = g for update;
  if game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if why is null or why not in ('their_request','no_show','moved','mistake','other') then
    raise exception 'Pick a reason for removing them'; end if;
  if why = 'other' and note_txt is null then raise exception 'Say why you''re removing them in the note'; end if;

  if exists (select 1 from public.game_players where game_id = g and user_id = person) then
    cid := public.free_seat(g, person, 'removed_by_host');
  else
    update public.table_requests set status = 'declined', decided_at = now()
     where game_id = g and user_id = person and status = 'accepted';
    if not found then raise exception 'That person isn''t at this table'; end if;
  end if;
  insert into public.seat_changes (game_id, user_id, action, reason, note, by_user, credit_id)
  values (g, person, 'removed', why, note_txt, auth.uid(), cid);
  return case when cid is null then 'removed' else 'credited' end;
end $$;

-- Puts someone else in a seat: removes one person and adds another in one step, so the seat can't be
-- taken in between. Returns what host_add_player returned for the new person.
create or replace function public.host_swap_player(g uuid, old_person uuid, new_person uuid,
  remove_why text, add_why text, why_note text default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if old_person = new_person then raise exception 'Pick someone different'; end if;
  perform public.host_remove_player(g, old_person, remove_why, why_note);
  return public.host_add_player(g, new_person, add_why, why_note);
end $$;

-- ============ GIVING UP A SEAT ============
-- The seat opens straight away. A paid seat becomes a credit for one drop-in seat. Returns the credit's
-- value in cents (0 when the seat was free).
create or replace function public.give_up_seat(g uuid) returns int
language plpgsql security definer set search_path = public as $$
declare game public.games; cid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into game from public.games where id = g for update;
  if game.id is null then raise exception 'Table not found'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;
  cid := public.free_seat(g, auth.uid(), 'gave_up_seat');
  insert into public.seat_changes (game_id, user_id, action, by_user, credit_id)
  values (g, auth.uid(), 'gave_up', auth.uid(), cid);
  return coalesce((select amount_cents from public.seat_credits where id = cid), 0);
end $$;

-- Taking a seat back after giving it up, while the table still has an open seat. If giving it up
-- made a credit, the credit pays for the seat again; if that credit has been spent elsewhere, a
-- member (or anyone, when the fee is $0) is seated free, and anyone else asks to join instead.
create or replace function public.take_back_seat(g uuid) returns void
language plpgsql security definer set search_path = public as $$
declare game public.games; last public.seat_changes; credit public.seat_credits; paid int; fee int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into game from public.games where id = g for update;
  if game.id is null or game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;
  if exists (select 1 from public.game_players where game_id = g and user_id = auth.uid()) then return; end if;
  select * into last from public.seat_changes where game_id = g and user_id = auth.uid()
   order by created_at desc limit 1;
  if last.action is distinct from 'gave_up' then raise exception 'You don''t have a seat to take back here'; end if;
  if public.seats_taken(g, auth.uid()) >= game.seats then
    raise exception 'Sorry, your seat has been taken. Try another table on the calendar.'; end if;

  if last.credit_id is not null then
    select * into credit from public.seat_credits where id = last.credit_id for update;
    if credit.used_at is null then
      update public.seat_credits set used_at = now(), used_game_id = g where id = credit.id;
      paid := credit.amount_cents;
    else
      fee := coalesce((select drop_in_fee_cents from public.club_settings limit 1), 1000);
      if not public.is_member() and fee > 0 then
        raise exception 'You''ve already used the credit from this seat. Ask to join the table instead.'; end if;
    end if;
  end if;

  insert into public.game_players (game_id, user_id, paid_cents) values (g, auth.uid(), paid);
  insert into public.seat_changes (game_id, user_id, action, by_user) values (g, auth.uid(), 'took_back', auth.uid());
end $$;

grant execute on function public.host_add_player(uuid, uuid, text, text) to authenticated;
grant execute on function public.host_remove_player(uuid, uuid, text, text) to authenticated;
grant execute on function public.host_swap_player(uuid, uuid, uuid, text, text, text) to authenticated;
grant execute on function public.give_up_seat(uuid) to authenticated;
grant execute on function public.take_back_seat(uuid) to authenticated;

-- ============ PAYING WITH A CREDIT ============
-- Same as before (table-requests.sql, invite-fee.sql), except that someone with a credit is seated
-- with it instead of being asked to pay, and a paid seat remembers what was paid.

create or replace function public.decide_request(r uuid, accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare req public.table_requests; game public.games; fee int; credit int;
begin
  select * into req from public.table_requests where id = r for update;
  if req.id is null then raise exception 'Request not found'; end if;
  select * into game from public.games where id = req.game_id for update;
  if game.id is null or not public.can_manage_table(game.id) then raise exception 'Request not found'; end if;

  if not accept then
    if req.status not in ('pending','accepted') then raise exception 'That request has already been answered'; end if;
    update public.table_requests set status = 'declined', decided_at = now() where id = r;
    return 'declined';
  end if;

  if req.status <> 'pending' then raise exception 'That request has already been answered'; end if;
  if game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;
  if public.seats_taken(game.id) >= game.seats then raise exception 'Your table is full'; end if;

  fee := coalesce((select drop_in_fee_cents from public.club_settings limit 1), 1000);
  if public.is_member(req.user_id) or fee = 0 then
    insert into public.game_players (game_id, user_id) values (game.id, req.user_id) on conflict do nothing;
    update public.table_requests set status = 'seated', decided_at = now(), fee_cents = null where id = r;
    return 'seated';
  end if;
  credit := public.use_seat_credit(req.user_id, game.id);
  if credit is not null then
    insert into public.game_players (game_id, user_id, paid_cents) values (game.id, req.user_id, credit) on conflict do nothing;
    update public.table_requests set status = 'seated', decided_at = now(), paid_at = now(), fee_cents = credit where id = r;
    return 'seated';
  end if;
  update public.table_requests set status = 'accepted', decided_at = now(), fee_cents = fee where id = r;
  return 'accepted';
end $$;

create or replace function public.join_with_invite(token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare game public.games; fee int; live public.table_requests; credit int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select member_status from public.profiles where id = auth.uid()) = 'rejected' then
    raise exception 'Your account wasn''t approved, so you can''t join tables. Please contact the club.'; end if;
  select * into game from public.games where invite_token = token and length(token) >= 16 for update;
  if game.id is null then raise exception 'That invite link is not valid'; end if;
  if exists (select 1 from public.game_players where game_id = game.id and user_id = auth.uid()) then return game.id; end if;
  if game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;

  fee := coalesce((select drop_in_fee_cents from public.club_settings limit 1), 1000);
  if game.session_id is null or public.is_member() or fee = 0 then
    insert into public.game_players (game_id, user_id) values (game.id, auth.uid());
    update public.table_requests set status = 'seated', decided_at = now(), fee_cents = null
     where game_id = game.id and user_id = auth.uid() and status in ('pending','accepted');
    return game.id;
  end if;

  select * into live from public.table_requests
   where game_id = game.id and user_id = auth.uid() and status in ('pending','accepted') for update;
  if live.status = 'accepted' then return game.id; end if;
  if public.seats_taken(game.id) >= game.seats then raise exception 'This table is full'; end if;

  -- A credit pays for the seat straight away.
  credit := public.use_seat_credit(auth.uid(), game.id);
  if credit is not null then
    insert into public.game_players (game_id, user_id, paid_cents) values (game.id, auth.uid(), credit);
    update public.table_requests set status = 'seated', decided_at = now(), paid_at = now(), fee_cents = credit
     where id = live.id;
    return game.id;
  end if;

  if live.id is not null then
    update public.table_requests set status = 'accepted', decided_at = now(), fee_cents = fee where id = live.id;
  else
    insert into public.table_requests (game_id, user_id, note, status, decided_at, fee_cents)
    values (game.id, auth.uid(), 'Joined with the invite link', 'accepted', now(), fee);
  end if;
  return game.id;
end $$;

create or replace function public.seat_paid_request(r uuid) returns text
language plpgsql security definer set search_path = public as $$
declare req public.table_requests;
begin
  select * into req from public.table_requests where id = r for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status in ('seated','paid') then return req.status; end if;
  begin
    insert into public.game_players (game_id, user_id, paid_cents) values (req.game_id, req.user_id, req.fee_cents)
      on conflict do nothing;
    update public.table_requests set status = 'seated', paid_at = now() where id = r;
    return 'seated';
  exception when others then
    update public.table_requests set status = 'paid', paid_at = now() where id = r;
    return 'paid';
  end;
end $$;
revoke execute on function public.seat_paid_request(uuid) from public, anon, authenticated;

-- The host no longer has a seat by default, but still can't ask to join their own table.
create or replace function public.request_to_join(g uuid, request_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare game public.games; new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select member_status from public.profiles where id = auth.uid()) = 'rejected' then
    raise exception 'Your account wasn''t approved, so you can''t join tables. Please contact the club.'; end if;
  select * into game from public.games where id = g;
  if game.id is null or game.status <> 'open' then raise exception 'That table is not open'; end if;
  if game.session_id is null then raise exception 'Only open play tables take requests'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;
  if game.host_id = auth.uid() then raise exception 'This is your table. Add yourself from Manage seats.'; end if;
  if exists (select 1 from public.game_players where game_id = g and user_id = auth.uid()) then
    raise exception 'You already have a seat at this table'; end if;
  if exists (select 1 from public.table_requests where game_id = g and user_id = auth.uid() and status in ('pending','accepted')) then
    raise exception 'You''ve already asked to join this table'; end if;
  if exists (select 1 from public.table_requests where game_id = g and user_id = auth.uid() and status = 'declined') then
    raise exception 'The host can''t fit you at this table. Try another one.'; end if;
  if public.seats_taken(g) >= game.seats then raise exception 'This table is full'; end if;
  insert into public.table_requests (game_id, user_id, note)
  values (g, auth.uid(), nullif(left(trim(request_note), 300), ''))
  returning id into new_id;
  return new_id;
end $$;
