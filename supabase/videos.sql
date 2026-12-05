-- Club Mahj videos. Run once in Supabase -> SQL Editor, after content.sql.

-- The admin uploads a video at /admin/videos and it shows on the public /videos page.
-- Files live in the public "videos" storage bucket; the browser uploads them there directly with
-- a one-time address the server hands out after checking the admin.
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 100),
  description text check (description is null or length(description) <= 1000),
  video_path text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.videos enable row level security;
create policy "videos are public" on public.videos for select using (true);
-- No write policies: the admin page writes with the service-role key after checking is_admin.

-- 50 MB a file, the most Supabase's Free plan allows. On the Pro plan you can raise it: change
-- the number here (bytes) AND set VIDEO_MAX_MB in Vercel to match, e.g. 500 MB:
--   update storage.buckets set file_size_limit = 524288000 where id = 'videos';
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 52428800, array['video/mp4','video/quicktime','video/webm'])
on conflict (id) do nothing;
