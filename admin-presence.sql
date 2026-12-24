-- Brainrot Battle: lightweight presence + private admin dashboard
-- Run in Supabase SQL Editor. Keeps player stats, XP, achievements and reviews intact.

create table if not exists public.bb_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null default 'Player',
  room_id uuid references public.bb_rooms(id) on delete set null,
  last_seen timestamptz not null default now()
);
create index if not exists bb_presence_last_seen_idx on public.bb_presence(last_seen desc);
create index if not exists bb_players_user_room_idx on public.bb_players(user_id,room_id);
create index if not exists bb_rooms_status_created_idx on public.bb_rooms(status,created_at);
alter table public.bb_presence enable row level security;
drop policy if exists "players manage own presence" on public.bb_presence;
create policy "players manage own presence" on public.bb_presence
  for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
grant select,insert,update,delete on public.bb_presence to authenticated;

create table if not exists public.bb_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.bb_admins enable row level security;
revoke all on public.bb_admins from anon, authenticated;

-- IMPORTANT: After opening admin.html once, copy the displayed User ID and
-- run this separately after replacing the UUID:
-- insert into public.bb_admins(user_id) values ('PASTE-YOUR-USER-UUID-HERE') on conflict do nothing;

create or replace function public.bb_presence_heartbeat(p_nickname text default 'Player', p_room_id uuid default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.bb_presence(user_id,nickname,room_id,last_seen)
  values(auth.uid(),left(coalesce(nullif(trim(p_nickname),''),'Player'),18),p_room_id,now())
  on conflict(user_id) do update set nickname=excluded.nickname,room_id=excluded.room_id,last_seen=now();
end; $$;
grant execute on function public.bb_presence_heartbeat(text,uuid) to authenticated;

create or replace function public.bb_cleanup_inactive_players()
returns jsonb language plpgsql security definer set search_path=public as $$
declare removed_members integer := 0; closed_rooms integer := 0;
begin
  -- Close abandoned waiting/playing rooms whose host has not checked in for 3 days.
  update public.bb_rooms r set status='closed'
  where r.status in ('waiting','playing') and r.created_at < now()-interval '3 days'
    and not exists(select 1 from public.bb_presence p where p.user_id=r.host_id and p.last_seen>now()-interval '3 days');
  get diagnostics closed_rooms = row_count;
  -- Remove memberships from rooms that were just closed or already closed.
  delete from public.bb_players pl
  where exists(select 1 from public.bb_rooms r where r.id=pl.room_id and r.status='closed');
  -- Remove stale memberships from any remaining active rooms. Progress tables are deliberately untouched.
  delete from public.bb_players pl
  where exists(select 1 from public.bb_rooms r where r.id=pl.room_id and r.status in ('waiting','playing'))
    and not exists(select 1 from public.bb_presence p where p.user_id=pl.user_id and p.last_seen>now()-interval '3 days');
  get diagnostics removed_members = row_count;
  delete from public.bb_presence where last_seen < now()-interval '3 days';
  return jsonb_build_object('removed_memberships',removed_members,'closed_rooms',closed_rooms);
end; $$;
revoke all on function public.bb_cleanup_inactive_players() from public,anon,authenticated;

create or replace function public.bb_admin_assert()
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.bb_admins where user_id=auth.uid()) then
    raise exception 'Admin access required';
  end if;
end; $$;
revoke all on function public.bb_admin_assert() from public,anon,authenticated;

create or replace function public.bb_admin_dashboard()
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb; conn jsonb;
begin
  perform public.bb_admin_assert();
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',p.user_id,'nickname',p.nickname,'last_seen',p.last_seen,
    'online',p.last_seen>now()-interval '2 minutes','room_id',p.room_id,
    'room_code',r.code,'room_status',r.status,'xp',s.xp,
    'current_win_streak',s.current_win_streak,'best_win_streak',s.best_win_streak,
    'total_wins',s.total_wins,'total_battles',s.total_battles
  ) order by p.last_seen desc),'[]'::jsonb) into result
  from public.bb_presence p left join public.bb_rooms r on r.id=p.room_id
  left join public.bb_player_stats s on s.user_id=p.user_id;
  select jsonb_build_object(
    'total',count(*),
    'active',count(*) filter(where state='active'),
    'idle',count(*) filter(where state='idle'),
    'idle_in_transaction',count(*) filter(where state='idle in transaction')
  ) into conn from pg_stat_activity where datname=current_database();
  return jsonb_build_object('players',result,'connections',conn,
    'active_rooms',(select count(*) from public.bb_rooms where status in ('waiting','playing')),
    'online_players',(select count(*) from public.bb_presence where last_seen>now()-interval '2 minutes'));
end; $$;
grant execute on function public.bb_admin_dashboard() to authenticated;

create or replace function public.bb_admin_kick_player(p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.bb_admin_assert();
  if p_user_id=auth.uid() then raise exception 'You cannot kick your own admin account'; end if;
  delete from public.bb_players where user_id=p_user_id;
  update public.bb_presence set room_id=null,last_seen=now() where user_id=p_user_id;
end; $$;
grant execute on function public.bb_admin_kick_player(uuid) to authenticated;

create or replace function public.bb_admin_close_room(p_room_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.bb_admin_assert();
  update public.bb_rooms set status='closed' where id=p_room_id and status in ('waiting','playing');
  delete from public.bb_players where room_id=p_room_id;
  update public.bb_presence set room_id=null where room_id=p_room_id;
end; $$;
grant execute on function public.bb_admin_close_room(uuid) to authenticated;

create or replace function public.bb_admin_run_cleanup()
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  perform public.bb_admin_assert();
  return public.bb_cleanup_inactive_players();
end; $$;
grant execute on function public.bb_admin_run_cleanup() to authenticated;

-- Enable hourly automatic cleanup where pg_cron is available. If unavailable,
-- use the Admin dashboard's Run 3-day cleanup button instead.
do $$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    if not exists(select 1 from cron.job where jobname='bb-three-day-presence-cleanup') then
      perform cron.schedule('bb-three-day-presence-cleanup','17 * * * *',
        'select public.bb_cleanup_inactive_players();');
    end if;
  end if;
exception when others then
  raise notice 'Automatic pg_cron scheduling was not available. Use the admin cleanup button.';
end $$;
