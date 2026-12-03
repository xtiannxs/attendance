-- Allow an active administrator to operate the gate camera.
create or replace function public.scan_student_qr_attendance(p_gate uuid,p_credential uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public, extensions as $$
declare
 s school_settings;
 student profiles;
 a attendance;
 prior gate_scan_receipts;
 target_id uuid;
 scan_date date;
 scanned_at timestamptz;
 outcome text;
 result jsonb;
 first_name text;
begin
 perform 1 from profiles where id=p_gate and role in ('gate','admin') and active and not must_change_password for share;
 if not found then raise exception 'Administrator or gate account required.'; end if;

 -- Serialize retransmissions, then follow the same lock order as QR issuance.
 perform pg_advisory_xact_lock(hashtextextended('gate-request:'||p_request::text,0));
 select student_id into target_id from student_qr_credentials where credential_id=p_credential;
 if not found then raise exception 'QR code is invalid or has been replaced.'; end if;
 select * into student from profiles where id=target_id and role='student' and active for share;
 if not found then raise exception 'Student account unavailable.'; end if;
 perform 1 from student_qr_credentials where student_id=target_id and credential_id=p_credential for share;
 if not found then raise exception 'QR code is invalid or has been replaced.'; end if;

 select * into prior from gate_scan_receipts where request_id=p_request;
 if found then
  if prior.gate_id<>p_gate or prior.credential_id<>p_credential then raise exception 'Scan request does not match.'; end if;
  return prior.result;
 end if;

 select * into s from school_settings where id=1;
 if not s.configured then raise exception 'School settings must be configured first.'; end if;
 scan_date:=(clock_timestamp() at time zone s.timezone)::date;
 -- The lock key also matches staff corrections for this student and day.
 perform pg_advisory_xact_lock(hashtextextended(target_id::text||scan_date::text,0));
 scanned_at:=clock_timestamp();
 if (scanned_at at time zone s.timezone)::date<>scan_date then raise exception 'School day changed. Try scanning again.'; end if;
 if not(extract(dow from scan_date)::int=any(s.school_days)) or scan_date::text=any(s.holidays)
 then raise exception 'No school attendance scheduled today.'; end if;

 select * into a from attendance where student_id=target_id and school_date=scan_date for update;
 if a.id is null then
  insert into attendance(student_id,school_date,time_in,late,in_code)
  values(target_id,scan_date,scanned_at,
   (scanned_at at time zone s.timezone)>(scan_date+s.start_time::time+make_interval(mins=>s.late_minutes)),
   upper(substr(encode(gen_random_bytes(6),'hex'),1,8)));
  outcome:='in';
 elsif a.time_out is not null then
  outcome:='complete';
  scanned_at:=a.time_out;
 elsif scanned_at<a.time_in+interval '60 seconds' then
  outcome:='already_in';
  scanned_at:=a.time_in;
 else
  update attendance set time_out=scanned_at,out_code=upper(substr(encode(gen_random_bytes(6),'hex'),1,8))
  where id=a.id;
  outcome:='out';
 end if;

 first_name:=split_part(trim(student.name),' ',1);
 result:=jsonb_build_object(
  'masked_name',first_name||case when position(' ' in trim(student.name))>0
   then ' '||left(regexp_replace(trim(student.name),'^.*\s',''),1)||'.' else '' end,
  'status',outcome,'recorded_at',scanned_at
 );
 insert into gate_scan_receipts(request_id,gate_id,credential_id,result)
 values(p_request,p_gate,p_credential,result);
 delete from gate_scan_receipts where created_at<clock_timestamp()-interval '7 days';
 return result;
end $$;
