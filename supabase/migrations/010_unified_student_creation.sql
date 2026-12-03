create table public.student_creation_jobs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id),
  request_id uuid not null unique,
  lrn text not null unique,
  student_id text not null unique,
  name text not null,
  grade text not null,
  section text not null,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.student_creation_jobs enable row level security;
revoke all on public.student_creation_jobs from public, anon, authenticated;
grant all on public.student_creation_jobs to service_role;

create function public.reserve_student_creation(p_actor uuid, p_request uuid, p_name text, p_lrn text, p_grade text, p_section text, p_student_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare job student_creation_jobs; candidate text;
begin
  if not exists(select 1 from profiles where id=p_actor and role='admin' and active and not must_change_password)
    then raise exception 'Administrator access required.'; end if;
  if p_lrn !~ '^[0-9]{12}$' or p_lrn is null or p_name is null or p_grade is null or p_section is null or length(btrim(p_name)) not between 1 and 100
     or length(btrim(p_grade)) not between 1 and 30 or length(btrim(p_section)) not between 1 and 40
     or (p_student_id is not null and p_student_id !~ '^[A-Za-z0-9_-]{1,40}$')
     then raise exception 'Invalid student details.'; end if;
  -- Serialize display-ID reservations as well as LRN checks across requests.
  perform pg_advisory_xact_lock(hashtextextended('student-create',0));
  select * into job from student_creation_jobs where request_id=p_request;
  if job.id is null then
    select * into job from student_creation_jobs where lrn=p_lrn and not completed;
  end if;
  if job.id is not null then
    if job.actor_id<>p_actor or job.name<>p_name or job.lrn<>p_lrn or job.grade<>p_grade or job.section<>p_section
       or (p_student_id is not null and job.student_id<>p_student_id)
      then raise exception 'A pending request has different student details. Contact the school office.'; end if;
    return to_jsonb(job);
  end if;
  if exists(select 1 from profiles where lrn=p_lrn or (p_student_id is not null and student_id=p_student_id))
    then raise exception 'Student ID or LRN already in the directory.'; end if;
  candidate := p_student_id;
  if candidate is null then
    loop
      candidate := next_manual_student_id();
      exit when not exists(select 1 from student_creation_jobs where student_id=candidate);
    end loop;
  end if;
  insert into student_creation_jobs(actor_id,request_id,lrn,student_id,name,grade,section)
    values(p_actor,p_request,p_lrn,candidate,p_name,p_grade,p_section)
    returning * into job;
  return to_jsonb(job);
end $$;

create function public.student_creation_auth_user(p_actor uuid,p_job uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.student_creation_jobs j
  join public.profiles actor on actor.id=p_actor and actor.role='admin' and actor.active and not actor.must_change_password
  join auth.users u on u.email='student-'||j.id::text||'@attendance.invalid'
  where j.id=p_job and j.actor_id=p_actor;
$$;

create function public.finish_student_creation(p_actor uuid,p_job uuid,p_auth uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare job student_creation_jobs; student profiles;
begin
  if not exists(select 1 from profiles where id=p_actor and role='admin' and active and not must_change_password)
    then raise exception 'Administrator access required.'; end if;
  select * into job from student_creation_jobs where id=p_job and actor_id=p_actor for update;
  if job.id is null then raise exception 'Student setup request not found.'; end if;
  if job.completed then
    select * into student from profiles where id=job.id;
    return to_jsonb(student)-'auth_user_id';
  end if;
  if not exists(select 1 from auth.users where id=p_auth and email='student-'||job.id::text||'@attendance.invalid')
    then raise exception 'Student login could not be verified.'; end if;
  insert into profiles(id,auth_user_id,student_id,name,lrn,grade,section,role,qr_only,must_change_password)
    values(job.id,p_auth,job.student_id,job.name,job.lrn,job.grade,job.section,'student',false,true)
    returning * into student;
  insert into student_qr_credentials(student_id) values(student.id);
  update student_creation_jobs set completed=true where id=job.id;
  return to_jsonb(student)-'auth_user_id';
end $$;
revoke all on function public.reserve_student_creation(uuid,uuid,text,text,text,text,text),public.student_creation_auth_user(uuid,uuid),public.finish_student_creation(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_student_creation(uuid,uuid,text,text,text,text,text),public.student_creation_auth_user(uuid,uuid),public.finish_student_creation(uuid,uuid,uuid) to service_role;

create or replace function public.student_sign_in_email(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  with matches as (
    select u.email,
      lower(p.student_id)=p_name as exact_id
    from public.profiles p join auth.users u on u.id=p.auth_user_id
    where p.role='student' and p.active and (
      lower(p.student_id)=p_name or
      lower(regexp_replace(btrim(replace(
        case when position(',' in p.name)>0 then regexp_replace(p.name,'\s+[^[:space:]]\.$','') else p.name end,
        ',',' ')), '[[:space:]]+', ' ', 'g'))=p_name
    )
  )
  select case when count(*) filter(where exact_id)=1 then min(email) filter(where exact_id)
    when count(*)=1 then min(email) end from matches;
$$;
