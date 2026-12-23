
-- Brainrot Battle: host-controlled lobby closing.
-- Run once in Supabase SQL Editor after the original schema and active-room trigger.

-- Add a distinct status so connected players can be notified that the host closed the lobby.
alter table public.bb_rooms drop constraint if exists bb_rooms_status_check;

alter table public.bb_rooms
  add constraint bb_rooms_status_check
  check (status in ('waiting','playing','finished','closed'));

-- Only the room host can close it.
-- Removing player rows releases their active-room membership.
create or replace function public.bb_close_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.bb_rooms
    where id = p_room_id and host_id = auth.uid()
      and status in ('waiting','playing')
  ) then
    raise exception 'Only the host can close an active lobby.';
  end if;

  update public.bb_rooms
  set status = 'closed'
  where id = p_room_id;

  delete from public.bb_players
  where room_id = p_room_id;
end;
$$;

grant execute on function public.bb_close_room(uuid) to authenticated;
