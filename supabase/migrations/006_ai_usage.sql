-- Daily per-user AI limit. Safe to run more than once.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  requests integer not null default 0,
  primary key (user_id, day)
);

-- No policies on purpose: users cannot read or reset their counters directly.
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.consume_ai_quota()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  daily_limit constant integer := 100;  -- change this to suit your Gemini quota
  uid uuid := auth.uid();
  used integer;
begin
  if uid is null then
    return false;
  end if;

  insert into public.ai_usage as u (user_id, day, requests)
  values (uid, (now() at time zone 'Asia/Kolkata')::date, 1)
  on conflict (user_id, day)
  do update set requests = u.requests + 1 where u.requests < daily_limit
  returning u.requests into used;

  return used is not null;
end;
$$;

revoke all on function public.consume_ai_quota() from public, anon;
grant execute on function public.consume_ai_quota() to authenticated;

notify pgrst, 'reload schema';
