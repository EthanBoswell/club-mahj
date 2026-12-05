-- Club Mahj: asking to join a table, and the open-play drop-in fee.
-- Run once in Supabase -> SQL Editor, after reservations.sql (and admin.sql, payments.sql).
--
-- How it works:
--   * Everyone can see who reserved each table at an open-play session.
--   * Anyone with an account (member or not, approved or not, but not a rejected one) can ask to
--     join a table. The host gets an email and accepts or declines on the table page.
--   * When the host accepts a member, the member is seated straight away.
--   * When the host accepts someone who isn't a member, their seat is held and they're sent to pay
--     the drop-in fee through Clover. They're seated once Clover confirms the payment. The fee is
--     set by the admin (default $10). A fee of $0 seats them straight away.
--   * Only members can reserve tables (unchanged), and the host's invite link still works as before.
--   * Members no longer take a seat at someone's table without asking: the host decides.

-- ============ DROP-IN FEE ============
alter table public.club_settings
  add column if not exists drop_in_fee_cents int not null default 1000 check (drop_in_fee_cents between 0 and 100000);

-- ============ REQUESTS ============
-- status:
--   pending    waiting for the host
--   accepted   host said yes to a non-member; seat held until they pay fee_cents
--   seated     at the table (a member accepted, or a non-member who paid)
--   paid       paid, but the table was gone or full by the time Clover confirmed (club refunds)
--   declined   host said no, or let go of a held seat
--   withdrawn  the person changed their mind
create table if not exists public.table_requests (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  note text check (char_length(note) <= 300),
  status text not null default 'pending'
    check (status in ('pending','accepted','seated','paid','declined','withdrawn')),
  fee_cents int,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  paid_at timestamptz
);
-- One live request per person per table.
create unique index if not exists table_requests_live on public.table_requests (game_id, user_id)
  where status in ('pending','accepted');
create index if not exists table_requests_game on public.table_requests (game_id);

alter table public.table_requests enable row level security;
-- The person who asked and the table's host can see a request. Changes go through the functions below.
create policy "requester or host reads requests" on public.table_requests for select using (
  auth.uid() = user_id or exists (select 1 from public.games g where g.id = game_id and g.host_id = auth.uid())
);

-- Links a drop-in payment to the request it pays for.
alter table public.orders add column if not exists table_request_id uuid references public.table_requests(id) on delete set null;

-- ============ SEATS ============
-- Seats held for accepted, unpaid requests count toward the table's 4 seats. (The person a seat is
-- held for can still take it.)
create or replace function public.seats_taken(g uuid, except_user uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select ((select count(*) from public.game_players where game_id = g)
        + (select count(*) from public.table_requests r where r.game_id = g and r.status = 'accepted'
             and r.user_id is distinct from except_user
             -- someone who also came in through the invite link already has their seat
             and not exists (select 1 from public.game_players p where p.game_id = g and p.user_id = r.user_id)))::int;
$$;
grant execute on function public.seats_taken(uuid, uuid) to anon, authenticated;

create or replace function public.check_seat_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap int; st text;
begin
  select seats, status into cap, st from public.games where id = new.game_id;
  if st <> 'open' then raise exception 'This game is no longer open'; end if;
  if public.seats_taken(new.game_id, new.user_id) >= cap then raise exception 'This table is full'; end if;
  return new;
end $$;

-- At open play, members join someone's table by asking now, not by taking a seat directly. (Hosts get
-- their seat from the games trigger, and invite links and accepted requests seat people through the
-- functions.) Old tables posted before the calendar keep the direct "take a seat".
drop policy if exists "members take a seat" on public.game_players;
create policy "members take a seat" on public.game_players for insert
  with check (auth.uid() = user_id and public.is_member()
    and exists (select 1 from public.games g where g.id = game_id and g.session_id is null));

-- ============ FUNCTIONS ============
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
  if game.host_id = auth.uid() or exists (select 1 from public.game_players where game_id = g and user_id = auth.uid()) then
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

-- The person who asked takes it back (also frees a held seat they haven't paid for).
create or replace function public.withdraw_request(r uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  update public.table_requests set status = 'withdrawn', decided_at = now()
   where id = r and user_id = auth.uid() and status in ('pending','accepted')
  returning game_id into g;
  if g is null then raise exception 'Request not found'; end if;
  return g;
end $$;

-- The host's answer. Accepting a member seats them. Accepting anyone else holds their seat until they
-- pay the drop-in fee (or seats them at once if the fee is $0). Declining an accepted, unpaid request
-- lets the seat go. Returns the request's new status.
create or replace function public.decide_request(r uuid, accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare req public.table_requests; game public.games; fee int;
begin
  select * into req from public.table_requests where id = r for update;
  if req.id is null then raise exception 'Request not found'; end if;
  select * into game from public.games where id = req.game_id for update;
  if game.host_id is distinct from auth.uid() then raise exception 'Request not found'; end if;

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
  update public.table_requests set status = 'accepted', decided_at = now(), fee_cents = fee where id = r;
  return 'accepted';
end $$;

-- Called by the server (service-role key) once Clover confirms a drop-in payment. Seats the person;
-- if the table was cancelled or filled up in the meantime, records the payment so the club can refund.
create or replace function public.seat_paid_request(r uuid) returns text
language plpgsql security definer set search_path = public as $$
declare req public.table_requests;
begin
  select * into req from public.table_requests where id = r for update;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status in ('seated','paid') then return req.status; end if;
  begin
    insert into public.game_players (game_id, user_id) values (req.game_id, req.user_id) on conflict do nothing;
    update public.table_requests set status = 'seated', paid_at = now() where id = r;
    return 'seated';
  exception when others then
    update public.table_requests set status = 'paid', paid_at = now() where id = r;
    return 'paid';
  end;
end $$;

grant execute on function public.request_to_join(uuid, text) to authenticated;
grant execute on function public.withdraw_request(uuid) to authenticated;
grant execute on function public.decide_request(uuid, boolean) to authenticated;
revoke execute on function public.seat_paid_request(uuid) from public, anon, authenticated;

-- When a table is cancelled, its open requests are let go.
create or replace function public.game_cancel_requests() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.table_requests set status = 'declined', decided_at = now()
     where game_id = new.id and status in ('pending','accepted');
  end if;
  return new;
end $$;
drop trigger if exists games_cancel_requests on public.games;
create trigger games_cancel_requests after update on public.games
  for each row execute function public.game_cancel_requests();
