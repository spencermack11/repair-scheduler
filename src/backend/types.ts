import type { CrewCell, CrewJob, DayOff, Group, ImportedFields, Manager, Person, RepairJob, RouteName, Visit } from '../types'

export interface Data {
  groups: Group[]
  people: Person[]
  managers: Manager[]
  crewCells: CrewCell[] // the elevator crew grid's week cells (read only, except "Mark Repair week")
  crewJobs: CrewJob[]
  repairs: RepairJob[]
  visits: Visit[]
  routes: RouteName[]
  daysOff: DayOff[] // single vacation days (empty until migration_days_off.sql has been run)
}

export type RowEvent =
  | { table: 'repair_jobs'; type: 'INSERT' | 'UPDATE'; row: RepairJob }
  | { table: 'repair_visits'; type: 'INSERT' | 'UPDATE'; row: Visit }
  | { table: 'repair_jobs' | 'repair_visits'; type: 'DELETE'; id: string }

export type RepairPatch = Partial<Omit<RepairJob, 'id'>>
export type VisitPatch = Partial<Pick<Visit, 'person_id' | 'day' | 'hours' | 'sort' | 'note'>>

export interface ImportSummary { added: number; updated: number; missing: number }

export interface Backend {
  kind: 'live' | 'demo'
  load(): Promise<Data>
  // row = a repair or booked day someone just saved (applied in place); null = something else changed (reload)
  subscribe(onChange: (e: RowEvent | null) => void): () => void
  // visits carry their own ids (made in the browser) so undo can put them back exactly
  addVisits(visits: Visit[]): Promise<void>
  updateVisits(changes: { id: string; patch: VisitPatch }[]): Promise<void>
  deleteVisits(ids: string[]): Promise<void>
  updateRepair(id: string, patch: RepairPatch): Promise<void>
  // upsert by repair number; anything not in `rows` is marked "not in latest export" (never deleted)
  importRepairs(rows: ImportedFields[], current: RepairJob[]): Promise<ImportSummary>
  addRepair(r: RepairJob): Promise<void>
  deleteRepair(id: string): Promise<void> // also removes its booked days
  markRepairWeek(personId: string, monday: string): Promise<void>
  saveRoute(route: number, name: string): Promise<void>
  // Saved city locations for the map, shared with the elevator scheduler's map (key 'st paul|MN')
  loadPlaces(): Promise<Record<string, { lat: number; lng: number }>>
  savePlace(key: string, lat: number, lng: number): Promise<void>
  deleteRoute(route: number): Promise<void>
  addDayOff(d: DayOff): Promise<void>
  deleteDayOff(id: string): Promise<void>
}

// Rows as stored: route = the export's route. In the app: route = your pick if you made one, else the export's.
export const withRoute = <T extends { route: number | null; route_override?: number | null }>(r: T) =>
  ({ ...r, route_override: r.route_override ?? null, export_route: r.route, route: r.route_override ?? r.route })

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
