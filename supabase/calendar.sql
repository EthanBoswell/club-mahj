-- Club Mahj calendar. Run once in Supabase -> SQL Editor, after admin.sql.
--
-- The admin publishes sessions on the club calendar, tennis-club style:
--   open_play  - open tables that members reserve to play with friends (reserving arrives in phase 3)
--   set_table  - a table at a set time the club runs (a social, a themed night)
--   lesson     - a private lesson or class, booked and paid through the Academy
-- The club has 3 tables for open play and club tables, plus a 4th table just for lessons. "tables" is
-- how many a session takes (always 1 for a lesson); the server checks that open play and club tables
-- at the same time never add up to more than 3, and that only one lesson runs at a time. Anyone can read the calendar; only the server writes it.

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('open_play','set_table','lesson')),
  title text not null check (length(title) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  tables int not null default 3 check (tables between 1 and 3),
  product_id text,
  details text,
  series_id uuid,
  status text not null default 'scheduled' check (status in ('scheduled','cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index sessions_starts_at on public.sessions (starts_at);
create index sessions_series on public.sessions (series_id) where series_id is not null;

alter table public.sessions enable row level security;
create policy "calendar is public" on public.sessions for select using (true);
-- No insert/update/delete policies: the admin pages write with the service-role key after checking is_admin.
