-- Link an authentication account to an existing student without changing attendance keys.
alter table public.profiles alter column auth_user_id drop expression;

create function public.link_new_profile_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.qr_only and new.auth_user_id is null then
    new.auth_user_id := new.id;
  end if;
  return new;
end;
$$;
create trigger profiles_link_auth_user before insert on public.profiles
for each row execute function public.link_new_profile_auth_user();

-- Resolve surname-first usernames in the trusted server only. Ambiguous names
-- must use their individually assigned account email.
create function public.student_sign_in_email(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select case when count(*) = 1 then min(u.email) end
  from public.profiles p
  join auth.users u on u.id = p.auth_user_id
  where p.role = 'student' and p.active
    and lower(regexp_replace(btrim(regexp_replace(
      case when position(',' in p.name) > 0
        then regexp_replace(p.name, '\s+[^[:space:]]\.$', '')
        else p.name end,
      ',', ' ', 'g')), '[[:space:]]+', ' ', 'g')) = p_name;
$$;
revoke all on function public.student_sign_in_email(text) from public, anon, authenticated;
grant execute on function public.student_sign_in_email(text) to service_role;
