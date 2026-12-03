create table public.gate_access_locks (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  locked_at timestamptz not null default now()
);
alter table public.gate_access_locks enable row level security;
revoke all on public.gate_access_locks from public, anon, authenticated;
grant all on public.gate_access_locks to service_role;
