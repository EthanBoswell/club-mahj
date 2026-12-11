-- Club Mahj now has a 4th table just for lessons and classes. OPTIONAL tidy-up: the website works
-- without it. Run once in Supabase -> SQL Editor if you like.
--
-- Lessons now always use the lesson table, so the site treats every lesson as taking 1 table no matter
-- what was saved. This makes the saved numbers match, for upcoming lessons only. Lessons have no member
-- reservations, so nothing else changes.
update public.sessions
   set tables = 1
 where kind = 'lesson'
   and tables <> 1
   and status = 'scheduled'
   and ends_at > now();

-- Upcoming lessons that overlap another lesson. Before today they could share the 3 club tables; now
-- there is one lesson table, so you may want to move one of these. (Existing ones are left as they are.)
select a.title, a.starts_at, a.ends_at, b.title as overlaps_with, b.starts_at as other_starts_at
  from public.sessions a
  join public.sessions b
    on b.kind = 'lesson' and b.status = 'scheduled' and b.id > a.id
   and b.starts_at < a.ends_at and a.starts_at < b.ends_at
 where a.kind = 'lesson' and a.status = 'scheduled' and a.ends_at > now()
 order by a.starts_at;
