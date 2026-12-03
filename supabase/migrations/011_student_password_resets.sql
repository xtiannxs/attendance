-- Credentials never belong in this audit trail. Only the trusted server can read it.
create table public.student_password_resets (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id),
  student_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text not null default 'started'
    check (outcome in ('started', 'completed', 'denied', 'failed'))
);
create index student_password_resets_actor_time on public.student_password_resets(actor_id, created_at);
create unique index student_password_resets_pending on public.student_password_resets(student_id) where outcome = 'started';
alter table public.student_password_resets enable row level security;
revoke all on public.student_password_resets from public, anon, authenticated;
grant select, insert, update on public.student_password_resets to service_role;

create function public.begin_student_password_reset(p_actor uuid, p_student uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  -- Serialize both rate-limit checks and concurrent resets, across server instances.
  perform pg_advisory_xact_lock(hashtextextended('password-reset', 0));
  if not exists (
    select 1 from public.profiles p where p.id = p_actor and p.role = 'admin'
      and p.active and not p.must_change_password and not exists (
        select 1 from public.gate_access_locks l where l.auth_user_id = p.auth_user_id
      )
  ) then raise exception 'Administrator access required.'; end if;
  if not exists (
    select 1 from public.profiles where id = p_student and role = 'student'
      and active and not qr_only and auth_user_id is not null
  ) then raise exception 'An active student sign-in account is required.'; end if;
  if (select count(*) from public.student_password_resets
      where actor_id = p_actor and created_at > now() - interval '15 minutes') >= 10
    then raise exception 'Too many reset attempts. Wait 15 minutes and try again.'; end if;
  -- Abandoned requests can be retried; in-flight requests cannot overlap.
  update public.student_password_resets set outcome = 'failed', finished_at = now()
    where student_id = p_student and outcome = 'started'
      and created_at < now() - interval '10 minutes';
  if exists (select 1 from public.student_password_resets
      where student_id = p_student and outcome = 'started')
    then raise exception 'A reset is already in progress. Wait a moment and try again.'; end if;
  insert into public.student_password_resets(actor_id, student_id)
    values(p_actor, p_student) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.begin_student_password_reset(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_student_password_reset(uuid, uuid) to service_role;
