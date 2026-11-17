# Repair Scheduler

Day-by-day scheduling for repair jobs. A sibling of the elevator crew scheduler: it uses the **same Supabase
database**, the same mechanics and crews, and the same account-manager colors.

## What it does

- **Week grid**: mechanics down the side (grouped by crew), Monday–Thursday across by default (Settings: Mon–Fri
  or Mon–Sat; an off day still shows when something is booked on it). Each day shows its repairs as chips colored
  by sales rep, with a bar of hours booked against a 10h day. You can book as much as you like on a day; past 10h
  the bar and total turn red.
- **Crew grid link**: each mechanic shows what the crew grid has them doing that week (Repair week, on a job,
  vacation, out). "Repair week" view shows only people on Repair weeks or with repairs booked. If someone has
  nothing on the crew grid, "+ Repair week" marks it there.
- **To-schedule list**: every open repair with hours left, building, unit, work type, town, route, rep,
  $ amount, age and flags (old requisition, idle, parts only, no estimate, over estimate). Filter by RS status,
  route, rep; sort by age, $, hours, idle, route or town; group by route, town or rep.
- **Booking**: drag a repair onto a day. Repairs up to 16h (Settings) go on that day in full, even if that makes
  it a long day. Bigger ones fill the day and offer to spread the rest over that mechanic's next work days. Drag chips to move them, Ctrl/Alt-drag to copy, × to remove. Undo/Redo
  (Ctrl+Z / Ctrl+Y). On a touch screen, tap **Place** on a repair, then tap the day.
- **Repair details**: all export fields, the five stages (RS, MC, SC, CC, AC), estimate vs done vs booked vs
  left, every booked day (change mechanic, day, hours, a note for that day), a "Book time" form that fills
  days automatically, plus notes, priority and hide.
- **Repairs tab**: every repair in a sortable table with scheduling columns next to the export's. Download CSV.
- **Summary tab**: next 8 weeks of capacity (Repair-week people × days × hours) vs booked, $ value booked,
  and the backlog by route, sales rep, RS status and age.
- **Print week**: an overview page plus one sheet per mechanic with building, town, route, unit, repair #,
  quote, work type, hours and notes. Also downloads the week as CSV.
- **Add a repair by hand**: "+ New repair" (to-schedule list or Repairs tab). Leave the repair number blank for
  M1001, M1002…, or enter the real one so a later export merges with it. Hand-added repairs can be edited or
  deleted from their details and are never flagged "not in latest export". Needs `migration_ready.sql`.
- **Crews of two**: crewmates are the two people the elevator crew grid has on the same jobs (or set by hand with
  "w/ …" under a mechanic's name). Dropping a repair on one crewmate splits it evenly
  with the other (a 5h job = 2.5h each). Jobs bigger than a day for the crew fill the day for both and offer to
  spread the rest over their next days together. × on one crewmate's chip moves its hours to the other.
- **✨ Auto schedule** (Schedule tab): fills the open days of everyone on a Repair week that week (from today on).
  🔥 Hot repairs first, then the oldest; each crew's week is built around its most urgent repair and filled with
  repairs near it, done in driving order. Crewmates get the same hours on the same days. Choose the crews, Ready
  repairs only (default), and the priority: Balanced, Stay close together, or Oldest first. It shows the plan first;
  "Book it" adds it in one step and Undo takes it all back. Anything already booked stays where it is and the plan
  is built around it: new repairs are picked near the towns a crew is already booked in, open hours on a day go to
  repairs near that day's booked job, and a repair a crew has started gets its remaining hours first (with that crew).
  Distances come from the same town lookups as the Map (`src/lib/places.ts`); the weights are in `src/lib/autoplan.ts`.
- **Vacation days**: hover any day on the schedule and click **🌴 Off** to mark that mechanic off for that one day
  (× clears it). The day shows 🌴 Vacation, nothing can be booked or moved onto it, a drop on their crewmate that day
  goes all to the crewmate, "Spread it" and Auto schedule skip it, and it comes off the week's hours and the Summary
  capacity. Whole weeks off still come from the elevator crew grid. Needs `migration_days_off.sql`.
- **Ready / Not ready**: parts in house or not. Starts from the export (Ready / Assigned = ready) and you can flip it
  on any card; your choice is kept through imports. Repairs the export shows as MC, SC, CC or AC complete are
  treated as finished and left off the to-schedule list.
- **🔥 Hot**: mark on any card; hot repairs sit at the top, and the 🔥 Hot filter shows only them.
- **Route repairs** tab: repairs of 8 hours or less on a route belong to that route's mechanic (including 0h time &
  material and full maintenance), one list per route. They stay off the crew to-schedule list. "To crew →" (or
  "Move to crew list" in a repair's details) sends one to the crews; "Give to …" sends it back. The 8h rule is
  `ROUTE_MAX_HOURS` in `src/lib/calc.ts`. Needs `migration_owner.sql`.
  In a repair's details, "Give to route mechanic…" hands any repair (including ones with no route) to any route
  mechanic; the pick survives imports. Needs `migration_route_override.sql`.
- **Send a route mechanic their list**: "Send list" on each route (Route repairs tab). On a phone it opens the share
  menu; on a computer it copies the message and link. The link (`…/?route=305`) opens a read-only, phone-sized page
  of that mechanic's open route repairs that stays up to date. No login.
- **Map** tab: one bubble per town with the number of repairs; click a bubble for the list (Open goes to the
  repair). Filter by crew/route, scheduled this week or not yet, type, route, Ready, Hot; color by sales rep,
  Ready, crew/route or type. Towns are looked up once (OpenStreetMap) and saved in `place_cache`, shared with the
  elevator scheduler's map (`migration_places.sql` if that table doesn't exist yet).
- **Repair types**: $0 = full maintenance, 0 hours with a $ amount = time & material (shown as T&M instead of an
  hour count). The Summary tab counts each type.
- **Route names**: route numbers show as the route mechanic's name (Settings → Routes to edit, shared with everyone).
- **Import**: pick the repair export CSV. Repairs are matched on Repair Number. New ones are added, existing
  ones get the latest numbers and status, and booked days, notes, priority and hidden marks are kept.
  Repairs missing from a new export are flagged "Not in latest export" (not deleted).

### How hours are counted

- **Done** = the export's actual install hours, or the hours of booked days already in the past, whichever is more.
- **Booked** = booked days from today on.
- **Left** = estimate − done − booked (never below zero). A repair drops off the to-schedule list when nothing is left.

## Setup

1. **Database**: in the elevator scheduler's Supabase project, open SQL Editor → New query, paste
   `migration_repairs.sql`, Run. It only adds two tables (`repair_jobs`, `repair_visits`) and never changes
   the elevator tables, except when someone clicks "+ Repair week", which adds a normal Repair cell to
   `assignments`.
   Also run `migration_routes.sql` (route numbers → mechanic names; edit them later under Settings → Routes)
   `migration_ready.sql` (hand-added repairs and the Ready / Not ready mark), `migration_owner.sql` (route repairs) and
   `migration_days_off.sql` (single vacation days).
2. **Settings**: copy `.env.example` to `.env.local` and fill in the same `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` as the elevator scheduler.
3. **Run**: `npm install`, then `npm run dev`.
4. **Deploy on Netlify** (settings are in `netlify.toml`): put the project on GitHub (everything except
   `node_modules`, `dist` and `.env.local`), then in Netlify: Add new project → Import an existing project → GitHub →
   pick the repo. Under Site configuration → Environment variables add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (same values as `.env.local`), then deploy. Later changes: upload the changed files to
   GitHub and Netlify redeploys on its own.
5. Open the app and **Import** the repair export.

Without the Supabase settings the app runs in **demo mode**: made-up mechanics, saved in that browser only.

## Files

- `src/lib/importer.ts`: reads the export (splits Repair Name into building / unit / work type / quote,
  Town into town / state, Status into the five stages; skips the totals rows at the bottom)
- `src/lib/calc.ts`: done / booked / left, flags, totals
- `src/lib/plan.ts`: spreading hours over days
- `src/store.ts`: data, undo/redo, settings
- `src/backend/`: `supabase.ts` (live), `demo.ts` (browser-only demo)
- `src/components/`: `WeekGrid`, `Queue`, `JobDrawer`, `RepairsTable`, `Summary`, `ImportDialog`, `PrintWeek`
