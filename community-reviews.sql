-- Brainrot Battle: public community ratings and reviews.
-- Run once in Supabase SQL Editor. Safe to re-run.

create table if not exists public.bb_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 2 and 18),
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bb_reviews_one_per_user unique (user_id)
);

alter table public.bb_reviews enable row level security;

grant select, insert, update on public.bb_reviews to authenticated;

drop policy if exists "Anyone can read community reviews" on public.bb_reviews;
create policy "Anyone can read community reviews"
  on public.bb_reviews for select
  to authenticated
  using (true);

drop policy if exists "Players can create their own review" on public.bb_reviews;
create policy "Players can create their own review"
  on public.bb_reviews for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Players can update their own review" on public.bb_reviews;
create policy "Players can update their own review"
  on public.bb_reviews for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists bb_reviews_updated_at_idx
  on public.bb_reviews (updated_at desc);
