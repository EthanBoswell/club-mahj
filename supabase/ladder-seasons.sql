-- Club Mahj ladder seasons. Run once in Supabase -> SQL Editor, after reservations.sql.
--
-- A season is a 5 to 9 week league. Players reserve a club table, play 4 NMJL games, and one of
-- them logs who won each game. The site works out everyone's points (lib/ladder.ts) and builds the
-- boards from them. Reading is public so anyone can see the standings; every write goes through
-- the server with the service-role key, after it checks who may log or fix a table.

-- ============ SEASONS ============
create table public.ladder_seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  starts_on date not null,
  ends_on date not null,
  best_per_week int not null default 2 check (best_per_week between 1 and 7),
  min_for_average int not null default 3 check (min_for_average between 1 and 50),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on < 9 * 7)
);
-- Seasons can't overlap, so every table belongs to at most one.
create extension if not exists btree_gist;
alter table public.ladder_seasons add constraint ladder_seasons_no_overlap
  exclude using gist (daterange(starts_on, ends_on, '[]') with &&);

-- ============ LOGGED SESSIONS ============
-- One row per club table that was played for the ladder. games holds the 4 results as the
-- players entered them, e.g. {"winner":0,"value":25,"from":2,"jokerless":false} or {"wall":true}.
create table public.ladder_sessions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.ladder_seasons(id) on delete cascade,
  game_id uuid not null unique references public.games(id) on delete cascade,
  played_on date not null,
  games jsonb not null check (jsonb_typeof(games) = 'array' and jsonb_array_length(games) = 4),
  entered_by uuid references public.profiles(id) on delete set null,
  edited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index ladder_sessions_season on public.ladder_sessions (season_id, played_on);

-- Each player's points for a session. Seats 0 to 3 are the order the games' winner and "from"
-- numbers refer to.
create table public.ladder_scores (
  session_id uuid not null references public.ladder_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seat int not null check (seat between 0 and 3),
  points int not null,
  primary key (session_id, user_id),
  unique (session_id, seat)
);
create index ladder_scores_user on public.ladder_scores (user_id);

alter table public.ladder_seasons enable row level security;
alter table public.ladder_sessions enable row level security;
alter table public.ladder_scores enable row level security;
create policy "seasons are public" on public.ladder_seasons for select using (true);
create policy "ladder sessions are public" on public.ladder_sessions for select using (true);
create policy "ladder scores are public" on public.ladder_scores for select using (true);
-- No write policies: the server writes with the service-role key after its own checks.

-- ============ ARCHIVE THE CHALLENGE LADDER ============
-- The old challenge ladder stays readable at /ladder/classic, but nobody can join it or issue,
-- answer or report challenges any more.
revoke execute on function public.join_ladder() from public, anon, authenticated;
revoke execute on function public.leave_ladder() from public, anon, authenticated;
revoke execute on function public.issue_challenge(uuid, text) from public, anon, authenticated;
revoke execute on function public.respond_challenge(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.cancel_challenge(uuid) from public, anon, authenticated;
revoke execute on function public.report_result(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.dispute_result(uuid) from public, anon, authenticated;
revoke execute on function public.confirm_result(uuid) from public, anon, authenticated;
