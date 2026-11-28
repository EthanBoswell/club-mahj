-- Club Mahj admin and member approval. Run once in Supabase -> SQL Editor, after schema.sql,
-- payments.sql and membership.sql.
--
-- A member is someone an admin has approved AND whose membership is paid up (the 3-day grace after
-- a paid month counts). The admin can waive the fee by granting free months, and can run a sale price.
-- Admin changes are made by the server with the service-role key, after it checks is_admin.
--
-- To make the first admin, run this with their sign-up email:
--   update public.profiles set is_admin = true, member_status = 'approved'
--    where id = (select id from auth.users where email = 'owner@example.com');

-- ============ MEMBER APPROVAL ============
-- Everyone who signed up before this runs is approved. New sign-ups start as pending.
alter table public.profiles
  add column member_status text not null default 'approved'
    check (member_status in ('pending','approved','rejected')),
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles(id) on delete set null;
alter table public.profiles alter column member_status set default 'pending';

create or replace function public.is_admin(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = uid), false);
$$;

-- Approved, and paid through now (plus the same 3 grace days as lib/payments/membership-service.ts).
create or replace function public.is_member(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
      join public.memberships m on m.user_id = p.id
     where p.id = uid and p.member_status = 'approved'
       and m.paid_through + interval '3 days' > now()
  );
$$;

grant execute on function public.is_admin(uuid) to anon, authenticated;
grant execute on function public.is_member(uuid) to anon, authenticated;

-- Members can still edit their own profile, but not the admin flag or their approval. Changes made
-- with the service-role key (no signed-in user) or by an admin are let through.
create or replace function public.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin(auth.uid()) then
    new.is_admin := old.is_admin;
    new.member_status := old.member_status;
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
  end if;
  return new;
end $$;
create trigger profiles_protect_fields before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ============ FEE WAIVERS ============
-- Every change an admin makes to someone's paid time, with who made it and why.
create table public.membership_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  admin_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('grant_months','set_paid_through')),
  months int,
  paid_through_before timestamptz,
  paid_through_after timestamptz not null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.membership_adjustments enable row level security;
create policy "admins read adjustments" on public.membership_adjustments for select using (public.is_admin());

-- ============ CLUB SETTINGS ============
-- One row. The sale price, when set and current, replaces the regular membership price at checkout.
create table public.club_settings (
  id boolean primary key default true check (id),
  sale_price_cents int check (sale_price_cents > 0),
  sale_label text,
  sale_starts_at timestamptz,
  sale_ends_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.club_settings (id) values (true);
alter table public.club_settings enable row level security;
create policy "settings are public" on public.club_settings for select using (true);

-- Admins can read every membership (members already read their own).
create policy "admins read memberships" on public.memberships for select using (public.is_admin());
