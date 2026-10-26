-- Repair scheduler tables. Run once in the SAME Supabase project as the elevator scheduler:
-- SQL Editor -> New query -> paste -> Run. Safe to run twice; it never touches the elevator tables' data.
--
-- repair_jobs   one row per repair from your export (updated by each import, matched on repair_number)
-- repair_visits hours for one mechanic, on one day, on one repair (this is the schedule)
-- The mechanics themselves come from the elevator scheduler's people / crew_groups tables.

create extension if not exists pgcrypto;

create table if not exists repair_jobs (
  id uuid primary key default gen_random_uuid(),
  repair_number text not null unique,
  customer_number text,
  building text not null default '',
  unit text,
  work_type text not null default '',
  quote text,
  town text,
  state text,
  sales_rep text,
  req_date date,
  amount numeric not null default 0,
  est_hours numeric not null default 0,
  act_hours numeric not null default 0,
  days_inactive int,
  route int,
  stage_rs text,
  stage_mc text,
  stage_sc text,
  stage_cc text,
  stage_ac text,
  in_latest_import boolean not null default true,
  last_import_at timestamptz,
  -- filled in by people in the app, never overwritten by an import
  priority boolean not null default false,
  hidden boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists repair_visits (
  id uuid primary key default gen_random_uuid(),
  repair_id uuid not null references repair_jobs(id) on delete cascade,
  person_id uuid not null references people(id),
  day date not null,
  hours numeric not null default 8 check (hours > 0 and hours <= 24),
  sort int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists repair_visits_day on repair_visits (day);
create index if not exists repair_visits_repair on repair_visits (repair_id);

-- Same open access as the elevator scheduler prototype (anyone with the web address).
alter table repair_jobs enable row level security;
alter table repair_visits enable row level security;
drop policy if exists "prototype open" on repair_jobs;
drop policy if exists "prototype open" on repair_visits;
create policy "prototype open" on repair_jobs for all using (true) with check (true);
create policy "prototype open" on repair_visits for all using (true) with check (true);

-- Live updates for everyone who has the schedule open.
do $$ begin alter publication supabase_realtime add table repair_jobs; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table repair_visits; exception when duplicate_object then null; end $$;
