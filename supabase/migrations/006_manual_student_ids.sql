-- Display IDs are separate from internal UUIDs, QR credentials and attendance keys.
create sequence public.manual_student_id_sequence;
revoke all on sequence public.manual_student_id_sequence from public, anon, authenticated;

create function public.next_manual_student_id() returns text
language plpgsql security definer set search_path = public as $$
declare
  number text;
  candidate text;
begin
  loop
    number := nextval('public.manual_student_id_sequence')::text;
    candidate := 'QR-' || lpad(number, greatest(6, length(number)), '0');
    if not exists(select 1 from profiles where student_id = candidate) then
      return candidate;
    end if;
  end loop;
end;
$$;
revoke all on function public.next_manual_student_id() from public, anon, authenticated;

-- Upgrade existing manual display IDs without replacing students or their QRs.
do $$
declare
  student record;
begin
  for student in
    select id from public.profiles
    where qr_only and student_id ~* '^QR-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    order by created_at, id
  loop
    update public.profiles set student_id = public.next_manual_student_id() where id = student.id;
  end loop;
end;
$$;

create or replace function public.add_qr_student(p_actor uuid, p_name text, p_lrn text, p_grade text, p_section text)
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
     or p_grade is null or char_length(btrim(p_grade)) not between 1 and 30
     or p_section is null or char_length(btrim(p_section)) not between 1 and 40 then
    raise exception 'Enter a student name, a valid 12-digit LRN, grade and section.';
  end if;
  loop
    insert into profiles (id, student_id, name, lrn, grade, section, role, qr_only, must_change_password)
    values (new_id, public.next_manual_student_id(), btrim(p_name), p_lrn, btrim(p_grade), btrim(p_section), 'student', true, false)
    on conflict (student_id) do nothing
    returning * into student;
    exit when found;
  end loop;
  insert into student_qr_credentials (student_id) values (student.id) returning credential_id into credential;
  return jsonb_build_object('student', to_jsonb(student) - 'auth_user_id', 'credential_id', credential);
end;
$$;
