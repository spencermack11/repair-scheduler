-- Single days off (vacation days) on the repair schedule. A whole week off stays on the elevator crew grid;
-- this is for one day at a time. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
create table if not exists repair_days_off (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id) on delete cascade,
  day date not null,
  note text,
  unique (person_id, day)
);
alter table repair_days_off enable row level security;
drop policy if exists "prototype open" on repair_days_off;
create policy "prototype open" on repair_days_off for all using (true) with check (true);
do $$ begin alter publication supabase_realtime add table repair_days_off; exception when duplicate_object then null; end $$;
