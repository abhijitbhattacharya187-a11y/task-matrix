-- Habit Tracker tables and per-user Row Level Security policies.
-- Run this migration in the Supabase SQL Editor.

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  frequency text not null default 'daily',
  category_color text not null default '#3b82f6',
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  completed_date date not null,
  constraint habit_logs_habit_date_unique unique (habit_id, completed_date)
);

create index if not exists habits_user_id_idx on public.habits(user_id);
create index if not exists habit_logs_user_date_idx
  on public.habit_logs(user_id, completed_date desc);

alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;

drop policy if exists "Users can read their habits" on public.habits;
create policy "Users can read their habits"
  on public.habits for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create their habits" on public.habits;
create policy "Users can create their habits"
  on public.habits for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their habits" on public.habits;
create policy "Users can update their habits"
  on public.habits for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can read their habit logs" on public.habit_logs;
create policy "Users can read their habit logs"
  on public.habit_logs for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.habits
      where habits.id = habit_logs.habit_id
        and habits.user_id = auth.uid()
    )
  );

drop policy if exists "Users can create their habit logs" on public.habit_logs;
create policy "Users can create their habit logs"
  on public.habit_logs for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.habits
      where habits.id = habit_logs.habit_id
        and habits.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update their habit logs" on public.habit_logs;
create policy "Users can update their habit logs"
  on public.habit_logs for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.habits
      where habits.id = habit_logs.habit_id
        and habits.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.habits
      where habits.id = habit_logs.habit_id
        and habits.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete their habit logs" on public.habit_logs;
create policy "Users can delete their habit logs"
  on public.habit_logs for delete
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.habits
      where habits.id = habit_logs.habit_id
        and habits.user_id = auth.uid()
    )
  );

grant select, insert, update on public.habits to authenticated;
grant select, insert, update, delete on public.habit_logs to authenticated;
