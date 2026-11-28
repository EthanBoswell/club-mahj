-- Club Mahj table reservations and invite links. Run once in Supabase -> SQL Editor, after calendar.sql.
--
-- Open play works like a tennis club:
--   * A member (approved and paid up) reserves one of a session's open tables. The table seats 4 and
--     the member holds the first seat. Open play is free for members.
--   * The host shares the table's invite link. Anyone with an approved account can join through it,
--     member or not, and guests don't pay. Without the link, only members can take a seat.
--   * The host can rename the table, move it to another open session, or cancel it up to 24 hours
--     before it starts.
-- Tables are no longer posted freely: every new table comes from a session on the club calendar.
-- Tables posted before this keep working.

alter table public.games
  add column session_id uuid references public.sessions(id) on delete set null,
  add column invite_token text unique default replace(gen_random_uuid()::text, '-', '');
create index games_session on public.games (session_id) where session_id is not null;

-- Every change to a table now goes through the functions below.
drop policy if exists "members host games" on public.games;
drop policy if exists "hosts edit own games" on public.games;
drop policy if exists "hosts delete own games" on public.games;

-- Taking a seat without the link is for members only.
drop policy if exists "members take a seat" on public.game_players;
create policy "members take a seat" on public.game_players for insert
  with check (auth.uid() = user_id and public.is_member());

-- The invite token is the key to the table, so only the host may read it (through table_invite below).
-- Postgres can't hide one column of a table-wide grant, so grant every other column instead.
revoke select on public.games from anon, authenticated;
grant select (id, host_id, title, style, skill, starts_at, location_name, city, seats, notes, status, created_at, session_id)
  on public.games to anon, authenticated;

create or replace function public.open_tables_left(s uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, (select tables from public.sessions where id = s)
    - (select count(*) from public.games where session_id = s and status = 'open'))::int;
$$;
grant execute on function public.open_tables_left(uuid) to anon, authenticated;

-- Checks a session can take one more reservation. Locks the session row so two members
-- can't take the last table at the same moment.
create or replace function public.claim_open_table(s uuid) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare sess public.sessions;
begin
  select * into sess from public.sessions where id = s for update;
  if sess.id is null or sess.status <> 'scheduled' or sess.kind <> 'open_play' then
    raise exception 'That session is not open for reservations'; end if;
  if sess.starts_at <= now() then raise exception 'That session has already started'; end if;
  if public.open_tables_left(s) < 1 then raise exception 'All tables for that session are reserved'; end if;
  if exists (select 1 from public.games where session_id = s and host_id = auth.uid() and status = 'open') then
    raise exception 'You already have a table reserved for that session'; end if;
  return sess;
end $$;

create or replace function public.reserve_table(s uuid, table_title text default null, table_notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sess public.sessions; new_id uuid; host_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.is_member() then raise exception 'Only members can reserve a table'; end if;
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
  update public.games set title = left(trim(table_title), 80), notes = nullif(trim(table_notes), '')
   where id = g and host_id = auth.uid() and status = 'open';
  if not found then raise exception 'Table not found'; end if;
end $$;

-- Moves the table and everyone at it to another open session. Allowed up to 24 hours before the
-- current time, like cancelling.
create or replace function public.move_table(g uuid, s uuid) returns void
language plpgsql security definer set search_path = public as $$
declare game public.games; sess public.sessions;
begin
  select * into game from public.games where id = g and host_id = auth.uid() and status = 'open' for update;
  if game.id is null then raise exception 'Table not found'; end if;
  if game.session_id = s then return; end if;
  if game.starts_at - interval '24 hours' < now() then
    raise exception 'Tables can only be changed up to 24 hours before they start'; end if;
  sess := public.claim_open_table(s);
  update public.games set session_id = s, starts_at = sess.starts_at where id = g;
end $$;

create or replace function public.cancel_table(g uuid) returns void
language plpgsql security definer set search_path = public as $$
declare game public.games;
begin
  select * into game from public.games where id = g and host_id = auth.uid() and status = 'open';
  if game.id is null then raise exception 'Table not found'; end if;
  if game.starts_at - interval '24 hours' < now() then
    raise exception 'Tables can only be cancelled up to 24 hours before they start'; end if;
  update public.games set status = 'cancelled' where id = g;
end $$;

-- The host's invite token, for the share link.
create or replace function public.table_invite(g uuid) returns text
language sql stable security definer set search_path = public as $$
  select invite_token from public.games where id = g and host_id = auth.uid();
$$;

-- The table behind an invite link, for the invite page. Doesn't need sign-in.
create or replace function public.table_for_invite(token text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.games where invite_token = token and length(token) >= 16;
$$;

-- Joining through the invite link: any approved account, member or not.
create or replace function public.join_with_invite(token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare game public.games;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select member_status from public.profiles where id = auth.uid()) <> 'approved' then
    raise exception 'Your account needs to be approved by the club before you can join a table'; end if;
  select * into game from public.games where invite_token = token and length(token) >= 16;
  if game.id is null then raise exception 'That invite link is not valid'; end if;
  if exists (select 1 from public.game_players where game_id = game.id and user_id = auth.uid()) then return game.id; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;
  insert into public.game_players (game_id, user_id) values (game.id, auth.uid());
  return game.id;
end $$;

grant execute on function public.reserve_table(uuid, text, text) to authenticated;
grant execute on function public.update_table(uuid, text, text) to authenticated;
grant execute on function public.move_table(uuid, uuid) to authenticated;
grant execute on function public.cancel_table(uuid) to authenticated;
grant execute on function public.table_invite(uuid) to authenticated;
grant execute on function public.table_for_invite(text) to anon, authenticated;
grant execute on function public.join_with_invite(text) to authenticated;
revoke execute on function public.claim_open_table(uuid) from public, anon, authenticated;

-- When the admin cancels a session, its reserved tables are cancelled too.
create or replace function public.session_cancel_tables() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.games set status = 'cancelled' where session_id = new.id and status = 'open';
  end if;
  return new;
end $$;
create trigger sessions_cancel_tables after update on public.sessions
  for each row execute function public.session_cancel_tables();

-- Keeps reserved tables in step when the admin edits a session: they follow a new start time, and a
-- session can't drop below the number of tables already reserved.
create or replace function public.session_sync_tables() returns trigger
language plpgsql security definer set search_path = public as $$
declare reserved int;
begin
  select count(*) into reserved from public.games where session_id = new.id and status = 'open';
  if new.status = 'scheduled' and new.tables < reserved then
    raise exception '% tables are already reserved for this session', reserved; end if;
  if new.starts_at <> old.starts_at then
    update public.games set starts_at = new.starts_at where session_id = new.id;
  end if;
  return new;
end $$;
create trigger sessions_sync_tables before update on public.sessions
  for each row execute function public.session_sync_tables();
