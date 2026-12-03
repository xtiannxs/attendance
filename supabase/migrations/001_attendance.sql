-- Run once in the Supabase SQL editor, on a fresh project.
create extension if not exists pgcrypto;
create table public.profiles (
 id uuid primary key references auth.users(id), student_id text unique,
 name text not null, grade text not null default '', section text not null default '',
 role text not null check(role in ('student','staff','admin','gate')),
 active boolean not null default true, must_change_password boolean not null default true,
 check(role <> 'student' or student_id is not null)
);
create table public.school_settings (
 id integer primary key check(id=1), school_name text not null default 'Your School',
 timezone text not null default 'Asia/Manila', start_time text not null default '08:00',
 late_minutes integer not null default 15 check(late_minutes between 0 and 180),
 arrival_cutoff text not null default '09:00', school_days integer[] not null default '{1,2,3,4,5}',
 holidays text[] not null default '{}', configured boolean not null default false
);
insert into public.school_settings(id) values(1);
create table public.attendance (
 id uuid primary key default gen_random_uuid(), student_id uuid not null references public.profiles(id),
 school_date date not null, time_in timestamptz not null, time_out timestamptz,
 late boolean not null, in_code text not null, out_code text,
 unique(student_id,school_date), check(time_out is null or time_out>=time_in)
);
create index attendance_day_idx on public.attendance(school_date);
create table public.gate_events (
 id uuid primary key default gen_random_uuid(),masked_name text not null,
 action text not null check(action in ('in','out')), code text not null,
 created_at timestamptz not null default now()
);
create index gate_events_recent_idx on public.gate_events(created_at desc);
create table public.attendance_audit (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references public.profiles(id),
 student_id uuid not null references public.profiles(id),reason text not null,
 before_record jsonb, after_record jsonb not null,created_at timestamptz not null default now()
);
-- The browser has NO direct table access. All operations pass through authenticated,
-- role-checked server endpoints. Service credentials must remain server-side.
alter table public.profiles enable row level security;
alter table public.school_settings enable row level security;
alter table public.attendance enable row level security;
alter table public.gate_events enable row level security;
alter table public.attendance_audit enable row level security;
revoke all on public.profiles, public.school_settings, public.attendance, public.gate_events, public.attendance_audit from anon, authenticated;
grant all on public.profiles, public.school_settings, public.attendance, public.gate_events, public.attendance_audit to service_role;

create function public.record_attendance(p_student uuid,p_action text) returns public.attendance
language plpgsql security definer set search_path=public as $$
declare s school_settings; p profiles; a attendance; d date; n timestamptz:=clock_timestamp(); c text; display_name text;
begin
 select * into s from school_settings where id=1;
 if not s.configured then raise exception 'School settings must be configured first.'; end if;
 select * into p from profiles where id=p_student and role='student' and active and not must_change_password;
 if not found then raise exception 'Student account unavailable.'; end if;
 d:=(n at time zone s.timezone)::date;
 perform pg_advisory_xact_lock(hashtextextended(p_student::text||d::text,0));
 n:=clock_timestamp();
 if (n at time zone s.timezone)::date<>d then raise exception 'School day changed. Scan the current gate code again.'; end if;
 select * into a from attendance where student_id=p_student and school_date=d for update;
 if p_action='in' and a.id is not null then return a; end if;
 if p_action='out' and a.time_out is not null then return a; end if;
 if not(extract(dow from d)::integer=any(s.school_days)) or d::text=any(s.holidays) then raise exception 'No school attendance scheduled today.'; end if;
 c:=upper(substr(encode(gen_random_bytes(6),'hex'),1,8));
 if p_action='in' then
  insert into attendance(student_id,school_date,time_in,late,in_code)
  values(p_student,d,n,(n at time zone s.timezone)>(d+s.start_time::time+make_interval(mins=>s.late_minutes)),c) returning * into a;
 elsif p_action='out' then
  if a.id is null then raise exception 'Record Time In before Time Out.'; end if;
  update attendance set time_out=n,out_code=c where id=a.id returning * into a;
 else raise exception 'Invalid attendance action.';
 end if;
 display_name:=split_part(trim(p.name),' ',1)||case when position(' ' in trim(p.name))>0 then ' '||left(regexp_replace(trim(p.name),'^.*\s',''),1)||'.' else '' end;
 insert into gate_events(masked_name,action,code,created_at) values(display_name,p_action,c,n);
 -- Keep this short-lived display feed small; original attendance remains intact.
 delete from gate_events where created_at<n-interval '1 day';
 return a;
end $$;

create function public.correct_attendance(p_actor uuid,p_student uuid,p_date date,p_in time,p_out time,p_reason text) returns public.attendance
language plpgsql security definer set search_path=public as $$
declare s school_settings; old_record attendance; updated_record attendance; arrival timestamptz; departure timestamptz;
begin
 if not exists(select 1 from profiles where id=p_actor and active and role in ('staff','admin') and not must_change_password) then raise exception 'Staff access required.'; end if;
 if not exists(select 1 from profiles where id=p_student and role='student') then raise exception 'Student not found.'; end if;
 if length(trim(p_reason))<5 then raise exception 'A correction reason is required.'; end if;
 select * into s from school_settings where id=1;
 if not s.configured then raise exception 'Configure the school settings first.'; end if;
 if p_date>(now() at time zone s.timezone)::date then raise exception 'Future attendance is not allowed.'; end if;
 arrival:=(p_date+p_in) at time zone s.timezone;
 departure:=case when p_out is null then null else (p_date+p_out) at time zone s.timezone end;
 if arrival>now() or departure>now() then raise exception 'Attendance time cannot be in the future.'; end if;
 if departure<arrival then raise exception 'Time Out must follow Time In.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_student::text||p_date::text,0));
 select * into old_record from attendance where student_id=p_student and school_date=p_date for update;
 insert into attendance(student_id,school_date,time_in,time_out,late,in_code,out_code)
 values(p_student,p_date,arrival,departure,(p_date+p_in)>(p_date+s.start_time::time+make_interval(mins=>s.late_minutes)),'STAFF',case when departure is null then null else 'STAFF' end)
 on conflict(student_id,school_date) do update set time_in=excluded.time_in,time_out=excluded.time_out,late=excluded.late,out_code=case when excluded.time_out is null then null else coalesce(attendance.out_code,'STAFF') end
 returning * into updated_record;
 insert into attendance_audit(actor_id,student_id,reason,before_record,after_record) values(p_actor,p_student,p_reason,case when old_record.id is null then null else to_jsonb(old_record) end,to_jsonb(updated_record));
 return updated_record;
end $$;
revoke all on function public.record_attendance(uuid,text) from public,anon,authenticated;
revoke all on function public.correct_attendance(uuid,uuid,date,time,time,text) from public,anon,authenticated;
grant execute on function public.record_attendance(uuid,text) to service_role;
grant execute on function public.correct_attendance(uuid,uuid,date,time,time,text) to service_role;
