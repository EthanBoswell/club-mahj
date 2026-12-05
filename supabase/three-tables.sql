-- Club Mahj now has 3 tables instead of 4. Run once in Supabase -> SQL Editor, after reservations.sql.
-- (A fresh install doesn't need this: calendar.sql already says 3.)
--
-- 1. Upcoming sessions that take 4 tables drop to 3. A session where members have already
--    reserved all 4 is left alone, so nobody's table is taken away; the admin can sort those out.
update public.sessions s
   set tables = 3
 where s.tables > 3
   and s.status = 'scheduled'
   and s.ends_at > now()
   and (select count(*) from public.games g where g.session_id = s.id and g.status = 'open') <= 3;

-- 2. From now on a session can take at most 3 tables. Past sessions keep their old number
--    ("not valid" skips checking rows that are already there).
alter table public.sessions drop constraint if exists sessions_tables_check;
alter table public.sessions add constraint sessions_tables_check check (tables between 1 and 3) not valid;
alter table public.sessions alter column tables set default 3;

-- 3. Anything still above 3 (should be nothing, or only sessions with 4 tables already reserved):
select id, title, starts_at, tables from public.sessions
 where tables > 3 and status = 'scheduled' and ends_at > now() order by starts_at;
