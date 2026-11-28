-- Club Mahj flyers and contact messages. Run once in Supabase -> SQL Editor, after admin.sql.

-- ============ FLYERS ============
-- The admin uploads a flyer picture (JPEG, PNG or WebP). It shows on the home page and the club
-- calendar between its dates. Pictures live in the public "flyers" storage bucket.
create table public.flyers (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 100),
  image_path text not null,
  link_url text check (link_url is null or link_url ~ '^(https://|/)'),
  show_from timestamptz,
  show_until timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (show_until is null or show_from is null or show_until > show_from)
);
alter table public.flyers enable row level security;
create policy "flyers are public" on public.flyers for select using (true);
-- No write policies: the admin page writes with the service-role key after checking is_admin.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('flyers', 'flyers', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

-- ============ CONTACT MESSAGES ============
create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  email text not null check (length(email) between 3 and 200),
  message text not null check (length(message) between 1 and 5000),
  user_id uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index contact_messages_email_time on public.contact_messages (lower(email), created_at);
alter table public.contact_messages enable row level security;
create policy "admins read messages" on public.contact_messages for select using (public.is_admin());
-- Messages are saved by the server (service-role key), never straight from the browser.
