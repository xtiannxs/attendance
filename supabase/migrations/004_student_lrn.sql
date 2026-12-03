-- QR-only students participate in attendance without an authentication account.
alter table public.profiles
  add column lrn text,
  add column qr_only boolean not null default false,
  add constraint profiles_lrn_format check (lrn is null or lrn ~ '^[0-9]{12}$'),
  add constraint profiles_qr_only_student check (not qr_only or (role = 'student' and lrn is not null)),
  add constraint profiles_lrn_unique unique (lrn);

alter table public.profiles
  add column auth_user_id uuid generated always as (case when qr_only then null else id end) stored
    unique references auth.users(id);
alter table public.profiles drop constraint profiles_id_fkey;

create function public.add_qr_student(p_actor uuid, p_name text, p_lrn text, p_grade text, p_section text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  student profiles;
  credential uuid;
  new_id uuid := gen_random_uuid();
begin
  if not exists (
    select 1 from profiles
    where id = p_actor and role = 'admin' and active and not must_change_password
  ) then
    raise exception 'Administrator access required.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100
     or p_lrn is null or p_lrn !~ '^[0-9]{12}$'
     or char_length(coalesce(p_grade, '')) > 30 or char_length(coalesce(p_section, '')) > 40 then
    raise exception 'Enter a student name and a valid 12-digit LRN.';
  end if;
  insert into profiles (id, student_id, name, lrn, grade, section, role, qr_only, must_change_password)
  values (new_id, 'QR-' || new_id::text, btrim(p_name), p_lrn, coalesce(p_grade, ''), coalesce(p_section, ''), 'student', true, false)
  returning * into student;
  insert into student_qr_credentials (student_id) values (student.id) returning credential_id into credential;
  return jsonb_build_object('student', to_jsonb(student) - 'auth_user_id', 'credential_id', credential);
end;
$$;

alter function public.scan_student_qr(uuid, uuid, uuid) rename to scan_student_qr_attendance;
revoke all on function public.scan_student_qr_attendance(uuid, uuid, uuid) from public, anon, authenticated, service_role;

create function public.scan_student_qr(p_gate uuid, p_credential uuid, p_request uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  attendance_result jsonb;
  lrn_suffix text;
begin
  attendance_result := scan_student_qr_attendance(p_gate, p_credential, p_request);
  select right(profiles.lrn, 4) into lrn_suffix
  from student_qr_credentials join profiles on profiles.id = student_qr_credentials.student_id
  where credential_id = p_credential;
  return attendance_result || jsonb_build_object('lrn_display', case when lrn_suffix is not null then '••••••••' || lrn_suffix end);
end;
$$;

revoke all on function public.add_qr_student(uuid, text, text, text, text),
  public.scan_student_qr(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.add_qr_student(uuid, text, text, text, text),
  public.scan_student_qr(uuid, uuid, uuid) to service_role;
