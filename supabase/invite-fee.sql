-- Club Mahj: the drop-in fee applies to invite links too. Run once in Supabase -> SQL Editor,
-- after table-requests.sql.
--
-- A host's invite link now works like an accepted request:
--   * A member who opens it is seated straight away, free.
--   * Anyone else with an account (approved or not, but not rejected) gets a held seat and pays the
--     drop-in fee through Clover; they're seated once the payment goes through. If the admin has set
--     the fee to $0, they're seated straight away.
-- Old tables posted before the calendar keep seating people through the link for free.

create or replace function public.join_with_invite(token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare game public.games; fee int; live public.table_requests;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select member_status from public.profiles where id = auth.uid()) = 'rejected' then
    raise exception 'Your account wasn''t approved, so you can''t join tables. Please contact the club.'; end if;
  select * into game from public.games where invite_token = token and length(token) >= 16 for update;
  if game.id is null then raise exception 'That invite link is not valid'; end if;
  if exists (select 1 from public.game_players where game_id = game.id and user_id = auth.uid()) then return game.id; end if;
  if game.status <> 'open' then raise exception 'This table is no longer open'; end if;
  if game.starts_at <= now() then raise exception 'This table has already started'; end if;

  fee := coalesce((select drop_in_fee_cents from public.club_settings limit 1), 1000);
  if game.session_id is null or public.is_member() or fee = 0 then
    insert into public.game_players (game_id, user_id) values (game.id, auth.uid());
    -- Anything they had asked for is settled now.
    update public.table_requests set status = 'seated', decided_at = now(), fee_cents = null
     where game_id = game.id and user_id = auth.uid() and status in ('pending','accepted');
    return game.id;
  end if;

  -- Not a member: hold a seat until they pay. An earlier request becomes the held seat.
  select * into live from public.table_requests
   where game_id = game.id and user_id = auth.uid() and status in ('pending','accepted') for update;
  if live.status = 'accepted' then return game.id; end if;
  if public.seats_taken(game.id) >= game.seats then raise exception 'This table is full'; end if;
  if live.id is not null then
    update public.table_requests set status = 'accepted', decided_at = now(), fee_cents = fee where id = live.id;
  else
    insert into public.table_requests (game_id, user_id, note, status, decided_at, fee_cents)
    values (game.id, auth.uid(), 'Joined with the invite link', 'accepted', now(), fee);
  end if;
  return game.id;
end $$;
grant execute on function public.join_with_invite(text) to authenticated;
