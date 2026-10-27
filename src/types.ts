// Shared with the elevator scheduler (same Supabase database, read here).
export interface Group { id: string; name: string; sort: number }
export interface Person { id: string; name: string; group_id: string; sort: number }
export interface Manager { name: string; color: string; sort: number } // color is '#RRGGBB'
export type CrewKind = 'job' | 'repair' | 'vacation' | 'out'
// One cell of the elevator crew grid: what a person is doing for a whole week.
export interface CrewCell { id: string; person_id: string; week_start: string; kind: CrewKind; job_id: string | null }
export interface CrewJob { id: // Shared with the elevator scheduler (same Supabase database, read here).
  export interface Group { id: string; name: string; sort: number }
  export interface Person { id: string; name: string; group_id: string; sort: number }
  export interface Manager { name: string; color: string; sort: number } // color is '#RRGGBB'
  export type CrewKind = 'job' | 'repair' | 'vacation' | 'out'
  // One cell of the elevator crew grid: what a person is doing for a whole week.
  export interface CrewCell { id: string; person_id: string; week_start: string; kind: CrewKind; job_id: string | null }
  export interface CrewJob { id: string; job_number: string; description: string }
  
  // The five stages from the repair export, e.g. "RS: Ready; MC: Pending; ..."
  export const STAGES = ['rs', 'mc', 'sc', 'cc', 'ac'] as const
  export type Stage = typeof STAGES[number]
  export const STAGE_LABEL: Record<Stage, string> = {
    rs: 'Ready to Schedule',
    mc: 'Mechanic Complete',
    sc: 'Supervisor Complete',
    cc: 'Admin Completion',
    ac: 'Accounting Completion',
  }
  
  // One repair from the export. Fields marked "yours" are never touched by an import.
  export interface RepairJob {
    id: string
    repair_number: string
    customer_number: string | null
    building: string // first line of Repair Name
    unit: string | null // e.g. MN18912
    work_type: string // the work description (the export cuts it off at a fixed length)
    quote: string | null // quote number, when the export shows it (may be cut off too)
    town: string | null
    state: string | null
    sales_rep: string | null
    req_date: string | null // yyyy-MM-dd, the day the repair was booked
    amount: number
    est_hours: number
    act_hours: number
    days_inactive: number | null
    route: number | null // the route in use: yours if you picked one (route_override), otherwise the export's
    export_route: number | null // the route the export (or the hand-added repair) gives; not a database column
    route_override: number | null // yours: the route mechanic you gave it to, when that's not the export's route
    stage_rs: string | null
    stage_mc: string | null
    stage_sc: string | null
  string; job_number: string; description: string }

// The five stages from the repair export, e.g. "RS: Ready; MC: Pending; ..."
export const STAGES = ['rs', 'mc', 'sc', 'cc', 'ac'] as const
export type Stage = typeof STAGES[number]
export const STAGE_LABEL: Record<Stage, string> = {
  rs: 'Ready to Schedule',
  mc: 'Mechanic Complete',
  sc: 'Supervisor Complete',
  cc: 'Admin Completion',
  ac: 'Accounting Completion',
}

// One repair from the export. Fields marked "yours" are never touched by an import.
export interface RepairJob {
  id: string
  repair_number: string
  customer_number: string | null
  building: string // first line of Repair Name
  unit: string | null // e.g. MN18912
  work_type: string // the work description (the export cuts it off at a fixed length)
  quote: string | null // quote number, when the export shows it (may be cut off too)
  town: string | null
  state: string | null
  sales_rep: string | null
  req_date: string | null // yyyy-MM-dd, the day the repair was booked
  amount: number
  est_hours: number
  act_hours: number
  days_inactive: number | null
  route: number | null
  stage_rs: string | null
  stage_mc: string | null
  stage_sc: string | null
  stage_cc: string | null
  stage_ac: string | null
  in_latest_import: boolean // false = it was missing from the newest export (most likely closed out)
  manual: boolean // added by hand in the app; imports never flag it missing. Becomes false once an export includes it.
  last_import_at: string | null
  // yours:
  priority: boolean // shown as Hot 🔥
  owner: 'route' | 'crew' | null // yours: who does it. null = automatic (8h or less on a route = route mechanic)
  parts_ready: boolean | null // yours: true = parts in house. null = go by the export (Ready / Assigned count as ready)
  hidden: boolean // taken off the to-schedule list by hand
  notes: string | null
}
export type ImportedFields = Omit<RepairJob, 'id' | 'priority' | 'hidden' | 'notes' | 'in_latest_import' | 'last_import_at' | 'manual' | 'parts_ready' | 'owner'>

// A block of hours for one mechanic, on one day, on one repair.
export interface Visit {
  id: string
  repair_id: string
  person_id: string
  day: string // yyyy-MM-dd
  hours: number
  sort: number
  note: string | null
}
export type VisitInput = Omit<Visit, 'id'>

// Who each route number belongs to, e.g. 305 -> Jeff Mueller.
export interface RouteName { route: number; name: string }
