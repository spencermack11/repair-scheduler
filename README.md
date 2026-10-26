# Repair Scheduler

Day-by-day scheduling for repair jobs. A sibling of the elevator crew scheduler: it uses the **same Supabase
database**, the same mechanics and crews, and the same account-manager colors.

## What it does

- **Week grid**: mechanics down the side (grouped by crew), Monday–Friday across (Saturday optional).
  Each day shows its repairs as chips colored by sales rep, with a bar of hours booked against a full day
  (8h by default; turns red when over).
- **Crew grid link**: each mechanic shows what the crew grid has them doing that week (Repair week, on a job,
  vacation, out). "Repair week" view shows only people on Repair weeks or with repairs booked. If someone has
  nothing on the crew grid, "+ Repair week" marks it there.
- **To-schedule list**: every open repair with hours left, building, unit, work type, town, route, rep,
  $ amount, age and flags (old requisition, idle, parts only, no estimate, over estimate). Filter by RS status,
  route, rep; sort by age, $, hours, idle, route or town; group by route, town or rep.
- **Booking**: drag a repair onto a day. It books what fits that day and offers to spread the rest over that
  mechanic's next open days. Drag chips to move them, Ctrl/Alt-drag to copy, × to remove. Undo/Redo
  (Ctrl+Z / Ctrl+Y). On a touch screen, tap **Place** on a repair, then tap the day.
- **Repair details**: all export fields, the five stages (RS, MC, SC, CC, AC), estimate vs done vs booked vs
  left, every booked day (change mechanic, day, hours, a note for that day), a "Book time" form that fills
  days automatically, plus notes, priority and hide.
- **Repairs tab**: every repair in a sortable table with scheduling columns next to the export's. Download CSV.
- **Summary tab**: next 8 weeks of capacity (Repair-week people × days × hours) vs booked, $ value booked,
  and the backlog by route, sales rep, RS status and age.
- **Print week**: an overview page plus one sheet per mechanic with building, town, route, unit, repair #,
  quote, work type, hours and notes. Also downloads the week as CSV.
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
   Also run `migration_routes.sql` (route numbers → mechanic names; edit them later under Settings → Routes).
2. **Settings**: copy `.env.example` to `.env.local` and fill in the same `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` as the elevator scheduler.
3. **Run**: `npm install`, then `npm run dev`.
4. **Deploy on Netlify** like the elevator scheduler: build command `npm run build`, publish directory `dist`,
   and add the two `VITE_SUPABASE_…` values under Site configuration → Environment variables.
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
