-- Club Mahj: free membership for everyone, not only new sign-ups. Run once in Supabase -> SQL Editor,
-- after open-signup.sql. Safe to run more than once.
--
-- open-signup.sql gave free time to new sign-ups and to people waiting for approval. People who were
-- approved earlier but never paid, or whose month ran out, still had to pay. This gives every account
-- that isn't marked "not approved" a membership through club_settings.free_membership_until (Dec 31
-- for the December trial). Anyone already paid past that date keeps their date.
--
-- It also adds claim_free_membership(), which the Membership page calls when someone presses
-- "Get my free membership", so anyone the bulk update missed can still get in by themselves.

-- One person: approve them (when sign-ups are open) and give them free time up to the offer date.
create or replace function public.grant_free_membership(uid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  s record;
  before timestamptz;
begin
  select auto_approve, free_membership_until into s from public.club_settings limit 1;
  if s.free_membership_until is null or s.free_membership_until <= now() then return null; end if;
  if (select member_status from public.profiles where id = uid) = 'rejected' then return null; end if;
  if s.auto_approve then
    update public.profiles set member_status = 'approved', approved_at = coalesce(approved_at, now())
     where id = uid and member_status = 'pending';
  end if;
  select paid_through into before from public.memberships where user_id = uid;
  if before is not null and before >= s.free_membership_until then return before; end if;
  insert into public.memberships (user_id, started_at, paid_through)
    values (uid, now(), s.free_membership_until)
    on conflict (user_id) do update set paid_through = excluded.paid_through, updated_at = now();
  insert into public.membership_adjustments (user_id, admin_id, kind, paid_through_before, paid_through_after, note)
    values (uid, null, 'set_paid_through', before, s.free_membership_until, 'Free membership offer');
  return s.free_membership_until;
end $$;
revoke execute on function public.grant_free_membership(uuid) from public, anon, authenticated;

-- For the signed-in person only.
create or replace function public.claim_free_membership() returns timestamptz
language sql security definer set search_path = public as $$
  select public.grant_free_membership(auth.uid());
$$;
revoke execute on function public.claim_free_membership() from public, anon;
grant execute on function public.claim_free_membership() to authenticated;

-- Everyone who has an account right now.
select count(*) filter (where public.grant_free_membership(id) is not null) as members_through_offer
  from public.profiles;
