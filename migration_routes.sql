-- Route names for the repair scheduler. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Fills in the route list from Oct 2026 without overwriting names already edited in the app (Settings > Routes).

create table if not exists repair_routes (
  route int primary key,
  name text not null
);
alter table repair_routes enable row level security;
drop policy if exists "prototype open" on repair_routes;
create policy "prototype open" on repair_routes for all using (true) with check (true);
do $$ begin alter publication supabase_realtime add table repair_routes; exception when duplicate_object then null; end $$;

insert into repair_routes (route, name) values
  (101, 'Sean Whaley'),
  (201, 'Pat Adas'),
  (202, 'Jamie Dittfach'),
  (203, 'Keith Bragelman'),
  (204, 'Clyde Marquette'),
  (301, 'Jason Alvarez'),
  (302, 'Charlie Notarino'),
  (304, 'Peter Krause'),
  (305, 'Jeff Mueller'),
  (306, 'Fred Carey'),
  (309, 'Jesse Leahy'),
  (310, 'Bob Aguilera'),
  (311, 'Sal Soto'),
  (312, 'Thomas Schmidt'),
  (401, 'Brad Toutant'),
  (402, 'Tyler Adams'),
  (501, 'Andy Krenik'),
  (502, 'Dustin Lotton'),
  (503, 'Dan Vannelli'),
  (601, 'Mike Bonack'),
  (701, 'John Yankowiak'),
  (703, 'Chris Vant'),
  (704, 'Neil Horn'),
  (9970, 'Chase Levos'),
  (9999, 'Matt Haller')
on conflict (route) do nothing;
