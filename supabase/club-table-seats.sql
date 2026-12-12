-- Club Mahj: people can take a seat at club tables, not only open play. Run once in Supabase ->
-- SQL Editor, after seat-management.sql. Safe to run more than once.
--
-- Before this, a table could only be set up inside an open-play session. Now club tables ("set_table"
-- on the calendar) work the same way: Take a seat sets up the next free table and seats the person.
-- Everything else in claim_open_table is unchanged.
create or replace function public.claim_open_table(s uuid) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare sess public.sessions;
begin
  select * into sess from public.sessions where id = s for update;
  if sess.id is null or sess.status <> 'scheduled' or sess.kind not in ('open_play','set_table') then
    raise exception 'That session is not open for reservations'; end if;
  if sess.starts_at <= now() then raise exception 'That session has already started'; end if;
  if public.open_tables_left(s) < 1 then raise exception 'All tables for that session are reserved'; end if;
  -- Admins set up as many tables as the session has; members hold one each.
  if not public.is_admin() and exists (select 1 from public.games where session_id = s and host_id = auth.uid() and status = 'open') then
    raise exception 'You already have a table reserved for that session'; end if;
  return sess;
end $$;
revoke execute on function public.claim_open_table(uuid) from public, anon, authenticated;
