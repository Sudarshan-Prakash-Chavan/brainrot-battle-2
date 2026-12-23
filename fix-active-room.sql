
-- BRAINROT BATTLE: enforce one active room per anonymous/authenticated user.
-- Run this once in Supabase SQL Editor AFTER the original schema.

create or replace function public.bb_prevent_multiple_active_rooms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare target_status text;
begin
  -- Serialize membership changes for this user to prevent simultaneous joins.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));

  select status
  into target_status
  from public.bb_rooms
  where id = new.room_id;

  if target_status in ('waiting','playing') and exists (
    select 1
    from public.bb_players p
    join public.bb_rooms r on r.id = p.room_id
    where p.user_id = new.user_id
      and p.room_id <> new.room_id
      and r.status in ('waiting','playing')
  ) then
    raise exception 'You are already in another active room. Leave it before joining or creating a new room.';
  end if;

  return new;
end;
$$;

drop trigger if exists bb_one_active_room_per_user
on public.bb_players;

create trigger bb_one_active_room_per_user
before insert or update of room_id, user_id
on public.bb_players
for each row
execute function public.bb_prevent_multiple_active_rooms();
