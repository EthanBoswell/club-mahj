-- Club Mahj open sign-up. Run once in Supabase -> SQL Editor, after admin.sql (and table-requests.sql).
--
-- Two switches on club_settings, both changed at /admin/pricing#signup:
--   * auto_approve            new sign-ups are approved the moment they create an account, so nobody
--                             waits for an admin. Off = the old flow (new sign-ups wait as pending).
--   * free_membership_until   while this date is in the future, every new sign-up gets a free
--                             membership up to it (logged in membership_adjustments). Nothing renews
--                             by itself, so there is no commitment: when it ends they are simply not
--                             a member until they pay. Empty = no free time.
--
-- Nothing else changes: admins can still mark someone "not approved", rejected accounts still can't
-- join tables, and non-members still pay the drop-in fee.

alter table public.club_settings
  add column if not exists auto_approve boolean not null default false,
  add column if not exists free_membership_until timestamptz;

-- Runs as each new profile is created (handle_new_user in schema.sql creates it at sign-up).
create or replace function public.open_signup_approve() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select auto_approve from public.club_settings limit 1), false) then
    new.member_status := 'approved';
    new.approved_at := now();
    new.approved_by := null;
  end if;
  return new;
end $$;
drop trigger if exists profiles_open_signup_approve on public.profiles;
create trigger profiles_open_signup_approve before insert on public.profiles
  for each row execute function public.open_signup_approve();

create or replace function public.open_signup_free_membership() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  until timestamptz := (select free_membership_until from public.club_settings limit 1);
begin
  if until is not null and until > now() then
    insert into public.memberships (user_id, started_at, paid_through)
      values (new.id, now(), until)
      on conflict (user_id) do nothing;
    if found then
      insert into public.membership_adjustments (user_id, admin_id, kind, paid_through_before, paid_through_after, note)
        values (new.id, null, 'set_paid_through', null, until, 'Free membership for new sign-ups');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_open_signup_free_membership on public.profiles;
create trigger profiles_open_signup_free_membership after insert on public.profiles
  for each row execute function public.open_signup_free_membership();

-- ============ TURN IT ON NOW (December 2026 free trial) ============
-- New sign-ups are approved straight away and are members free through Dec 31 (Eastern).
update public.club_settings
   set auto_approve = true,
       free_membership_until = '2026-12-31 23:59:59 America/New_York',
       updated_at = now();

-- Everyone already waiting for approval: approve them and give them the same free time.
-- (Rejected accounts are left alone. Anyone already paid up keeps their paid time.)
with waiting as (
  update public.profiles set member_status = 'approved', approved_at = now()
   where member_status = 'pending'
  returning id
), granted as (
  insert into public.memberships (user_id, started_at, paid_through)
  select id, now(), '2026-12-31 23:59:59 America/New_York'::timestamptz from waiting
  on conflict (user_id) do update set paid_through = excluded.paid_through, updated_at = now()
    where public.memberships.paid_through < excluded.paid_through
  returning user_id, paid_through
)
insert into public.membership_adjustments (user_id, admin_id, kind, paid_through_after, note)
select user_id, null, 'set_paid_through', paid_through, 'Free membership for new sign-ups (approved when sign-up opened)' from granted;
