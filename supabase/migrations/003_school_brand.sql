-- Set the branded default while preserving school names configured by admins.
alter table public.school_settings
  alter column school_name set default 'Olinsterg College Inc.';

update public.school_settings
set school_name = 'Olinsterg College Inc.'
where school_name in ('Your School', 'Greenfield Academy');
