-- Existing students retain their records. New students receive a creation time.
alter table public.profiles add column created_at timestamptz not null default now();
