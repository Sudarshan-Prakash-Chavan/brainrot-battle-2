
-- BRAINROT BATTLE: Supabase setup
-- Run this entire file in Supabase Dashboard > SQL Editor.
-- The client uses only the anon/publishable key. NEVER expose service_role.

create extension if not exists pgcrypto;

create table if not exists public.bb_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting'
    check (status in ('waiting','playing','finished')),
  current_question integer not null default -1
    check (current_question between -1 and 10),
  question_started_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.bb_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.bb_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 2 and 18),
  generation text not null
    check (generation in ('genz','millennial','spectator')),
  score integer not null default 0 check (score >= 0),
  joined_at timestamptz not null default now(),
  unique(room_id,user_id)
);

create table if not exists public.bb_answers (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.bb_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_index integer not null check (question_index between 0 and 9),
  selected_option integer not null check (selected_option between 0 and 3),
  is_correct boolean not null,
  points integer not null default 0,
  created_at timestamptz not null default now(),
  unique(room_id,user_id,question_index)
);

create table if not exists public.bb_questions (
  question_index integer primary key check (question_index between 0 and 9),
  category text not null,
  prompt text not null,
  options jsonb not null,
  correct_option integer not null check (correct_option between 0 and 3)
);

insert into public.bb_questions(question_index,category,prompt,options,correct_option) values
(0,'MEME CULTURE','What does rizz mean?','["Confidence or charm","Being very tired","A gaming rank","A dance move"]',0),
(1,'INTERNET LINGO','What does NPC stand for in gaming?','["New Player Challenge","Non-Player Character","Next Personal Comeback","No Permission Code"]',1),
(2,'MILLENNIAL CORE','Which platform made the phrase pokes famous?','["MySpace","Facebook","Orkut","Tumblr"]',1),
(3,'MEME CULTURE','What does GOAT mean?','["Greatest Of All Time","Get Out And Try","Game Of Another Team","Good On All Trends"]',0),
(4,'POP CULTURE','Which series features the Upside Down?','["Wednesday","Dark","Stranger Things","Euphoria"]',2),
(5,'INTERNET LINGO','What does POV stand for?','["Point Of View","Power Of Video","Picture On Video","Personal Online Vibe"]',0),
(6,'MILLENNIAL CORE','Which app was famous for 6-second looping videos?','["Vine","BeReal","Snapchat","Periscope"]',0),
(7,'MEME CULTURE','What does delulu playfully shorten?','["Delicious","Delusional","Deliberate","Delivery"]',1),
(8,'POP CULTURE','Who released the album 1989?','["Adele","Taylor Swift","Dua Lipa","Katy Perry"]',1),
(9,'INTERNET LINGO','What does iykyk mean?','["If You Know, You Know","IY Keep Your Keyboard","Is Your Key Yours?","I Yield, You Keep"]',0)
on conflict(question_index) do update
set category=excluded.category,
    prompt=excluded.prompt,
    options=excluded.options,
    correct_option=excluded.correct_option;

alter table public.bb_rooms enable row level security;
alter table public.bb_players enable row level security;
alter table public.bb_answers enable row level security;
alter table public.bb_questions enable row level security;

-- Rooms
drop policy if exists "rooms read for authenticated" on public.bb_rooms;
create policy "rooms read for authenticated"
on public.bb_rooms for select to authenticated using (true);

drop policy if exists "players create rooms" on public.bb_rooms;
create policy "players create rooms"
on public.bb_rooms for insert to authenticated
with check (host_id = auth.uid());

drop policy if exists "host updates room" on public.bb_rooms;
create policy "host updates room"
on public.bb_rooms for update to authenticated
using (host_id = auth.uid())
with check (host_id = auth.uid());

-- Players
drop policy if exists "players roster read" on public.bb_players;
create policy "players roster read"
on public.bb_players for select to authenticated using (true);

drop policy if exists "player joins as self" on public.bb_players;
create policy "player joins as self"
on public.bb_players for insert to authenticated
with check (user_id = auth.uid());

drop policy if exists "player updates self" on public.bb_players;
create policy "player updates self"
on public.bb_players for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "player leaves self" on public.bb_players;
create policy "player leaves self"
on public.bb_players for delete to authenticated
using (user_id = auth.uid());

-- Answers
drop policy if exists "answers read" on public.bb_answers;
create policy "answers read"
on public.bb_answers for select to authenticated using (true);

-- Questions are fetched only through the RPC below.

create or replace function public.bb_get_question(
  p_room_id uuid,
  p_question_index integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.bb_questions%rowtype;
begin
  if not exists(
    select 1 from public.bb_players
    where room_id=p_room_id and user_id=auth.uid()
  ) then
    raise exception 'You are not in this room';
  end if;

  select * into q from public.bb_questions
  where question_index=p_question_index;

  if not found then
    raise exception 'Question not found';
  end if;

  return jsonb_build_object(
    'category',q.category,
    'prompt',q.prompt,
    'options',q.options
  );
end;
$$;

create or replace function public.bb_submit_answer(
  p_room_id uuid,
  p_question_index integer,
  p_selected integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.bb_questions%rowtype;
  r public.bb_rooms%rowtype;
  pts integer;
  correct boolean;
begin
  select * into r from public.bb_rooms where id=p_room_id;

  if not found or r.status <> 'playing'
     or r.current_question <> p_question_index then
    raise exception 'This question is no longer active';
  end if;

  if not exists(
    select 1 from public.bb_players
    where room_id=p_room_id and user_id=auth.uid()
  ) then
    raise exception 'You are not in this room';
  end if;

  if now() > r.question_started_at + interval '16 seconds' then
    raise exception 'Time is up';
  end if;

  select * into q from public.bb_questions
  where question_index=p_question_index;

  if not found then
    raise exception 'Question not found';
  end if;

  correct := (p_selected=q.correct_option);

  pts := case when correct then
    greatest(
      100,
      250 - floor(
        extract(epoch from (now()-r.question_started_at))*10
      )::integer
    )
    else 0
  end;

  insert into public.bb_answers(
    room_id,user_id,question_index,selected_option,is_correct,points
  )
  values(
    p_room_id,auth.uid(),p_question_index,p_selected,correct,pts
  );

  update public.bb_players
  set score=score+pts
  where room_id=p_room_id and user_id=auth.uid();

  return jsonb_build_object('is_correct',correct,'points',pts);

exception when unique_violation then
  raise exception 'You have already answered this question';
end;
$$;

grant execute on function public.bb_get_question(uuid,integer)
to authenticated;

grant execute on function public.bb_submit_answer(uuid,integer,integer)
to authenticated;

-- Enable realtime events
do $$
begin
  alter publication supabase_realtime add table public.bb_rooms;
exception
  when duplicate_object then null;
  when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.bb_players;
exception
  when duplicate_object then null;
  when others then null;
end $$;
