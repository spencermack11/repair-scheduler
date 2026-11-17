import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_MANAGERS } from '../lib/colors'
import { addDays, mondayOf, today } from '../lib/dates'
import { DEFAULT_ROUTES } from '../lib/routes'
import type { CrewCell, CrewJob, Group, ImportedFields, Manager, Person, RepairJob, RouteName, Visit, DayOff } from '../types'
import { withRoute, type Backend, type Data, type ImportSummary } from './types'

// The live backend: the same Supabase project as the elevator scheduler.
// Reads people, crews, account manager colors and the crew grid from the elevator tables;
// reads and writes repair_jobs and repair_visits (see migration_repairs.sql).

const CREW_WEEKS_BACK = 8
const CREW_WEEKS_AHEAD = 52

const friendly = (e: { message: string; code?: string }) => {
  if (e.code === '42P01' || /relation .*repair_/.test(e.message)) return 'The repair tables are not set up yet. Run migration_repairs.sql in Supabase, then reload this page.'
  if (e.code === '42703' || /column .*(manual|parts_ready|owner|route_override)/.test(e.message)) return `This needs a database update. Run ${/route_override/.test(e.message) ? 'migration_route_override.sql' : /owner/.test(e.message) ? 'migration_owner.sql' : 'migration_ready.sql'} in Supabase, then reload this page.`
  if (e.code === '23505' || /duplicate key/.test(e.message)) return 'A repair with that repair number already exists.'
  if (/fetch/i.test(e.message)) return 'Could not reach the database. Check your internet connection and try again.'
  return e.message
}
const check = <T,>(r: { data: T | null; error: { message: string; code?: string } | null }): T => {
  if (r.error) throw new Error(friendly(r.error))
  return r.data as T
}

// Supabase returns at most 1,000 rows per request, so read big tables in pages.
async function fetchAll<T>(db: SupabaseClient, table: string, cols: string, order: string, filter?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const size = 1000
  const rows: T[] = []
  for (let from = 0; ; from += size) {
    let q = db.from(table).select(cols).order(order).range(from, from + size - 1)
    if (filter) q = filter(q)
    const data = check<T[]>(await q)
    rows.push(...data)
    if (data.length < size) return rows
  }
}

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))
// numeric columns arrive as strings; columns added by later migrations may be missing
const normRepair = (r: RepairJob): RepairJob => withRoute({ ...r, manual: !!r.manual, parts_ready: r.parts_ready ?? null, owner: r.owner ?? null, amount: num(r.amount), est_hours: num(r.est_hours), act_hours: num(r.act_hours) })
const normVisit = (v: Visit): Visit => ({ id: v.id, repair_id: v.repair_id, person_id: v.person_id, day: v.day, hours: num(v.hours), sort: v.sort, note: v.note })

export function supabaseBackend(url: string, key: string): Backend {
  const db = createClient(url, key)
  return {
    kind: 'live',

    async load(): Promise<Data> {
      const mon = mondayOf(today())
      const from = addDays(mon, -7 * CREW_WEEKS_BACK)
      const to = addDays(mon, 7 * CREW_WEEKS_AHEAD)
      const [groups, people, managersRes, crewCells, crewJobs, repairs, visits, routesRes, offRes] = await Promise.all([
        db.from('crew_groups').select('id,name,sort').order('sort').then(r => check<Group[]>(r)),
        db.from('people').select('id,name,group_id,sort').eq('active', true).order('sort').then(r => check<Person[]>(r)),
        db.from('account_managers').select('name,color,sort').order('sort'),
        fetchAll<CrewCell>(db, 'assignments', 'id,person_id,week_start,kind,job_id', 'id', q => q.gte('week_start', from).lte('week_start', to)),
        fetchAll<CrewJob>(db, 'jobs', 'id,job_number,description', 'job_number'),
        fetchAll<RepairJob>(db, 'repair_jobs', '*', 'repair_number'),
        fetchAll<Visit>(db, 'repair_visits', 'id,repair_id,person_id,day,hours,sort,note', 'day'),
        db.from('repair_routes').select('route,name').order('route'),
        db.from('repair_days_off').select('id,person_id,day,note').gte('day', from),
      ])
      const managers = managersRes.error ? DEFAULT_MANAGERS : (managersRes.data as Manager[])
      // until migration_routes.sql has been run, use the built-in list
      const routes = routesRes.error ? DEFAULT_ROUTES : (routesRes.data as RouteName[])
      return {
        groups, people, managers, crewCells, crewJobs, routes,
        daysOff: offRes.error ? [] : (offRes.data as DayOff[]), // until migration_days_off.sql has been run
        // numeric columns arrive as strings
        repairs: repairs.map(normRepair),
        visits: visits.map(normVisit),
      }
    },

    subscribe(onChange) {
      let timer: ReturnType<typeof setTimeout>
      const ping = () => { clearTimeout(timer); timer = setTimeout(() => onChange(null), 400) }
      const channel = db.channel('repair-schedule')
      // Repairs and booked days change one row at a time: apply just that row instead of reloading everything.
      for (const table of ['repair_jobs', 'repair_visits'] as const) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Record<string, unknown>; old: Record<string, unknown> }) => {
          if (p.eventType === 'DELETE') { if (p.old?.id) onChange({ table, type: 'DELETE', id: String(p.old.id) }); else ping(); return }
          if (!p.new?.id) return ping()
          if (table === 'repair_jobs') onChange({ table, type: p.eventType, row: normRepair(p.new as unknown as RepairJob) })
          else onChange({ table, type: p.eventType, row: normVisit(p.new as unknown as Visit) })
        })
      }
      for (const table of ['people', 'crew_groups', 'assignments', 'account_managers', 'repair_routes', 'repair_days_off']) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, ping)
      }
      channel.subscribe()
      return () => { clearTimeout(timer); void db.removeChannel(channel) }
    },

    async addVisits(visits) {
      if (visits.length) check(await db.from('repair_visits').insert(visits))
    },
    async updateVisits(changes) {
      await Promise.all(changes.map(async c => check(await db.from('repair_visits').update(c.patch).eq('id', c.id))))
    },
    async deleteVisits(ids) {
      for (const part of chunks(ids, 200)) check(await db.from('repair_visits').delete().in('id', part))
    },
    async updateRepair(id, patch) {
      check(await db.from('repair_jobs').update(patch).eq('id', id))
    },

    async importRepairs(rows: ImportedFields[], current: RepairJob[]): Promise<ImportSummary> {
      const now = new Date().toISOString()
      // once an export includes a hand-added repair it's an ordinary imported one (skip if the column isn't there yet)
      const hasManual = current.some(r => r.manual)
      const known = new Set(current.map(r => r.repair_number))
      const incoming = new Set(rows.map(r => r.repair_number))
      for (const part of chunks(rows, 300)) {
        check(await db.from('repair_jobs').upsert(part.map(r => ({ ...r, in_latest_import: true, last_import_at: now, ...(hasManual ? { manual: false } : {}) })), { onConflict: 'repair_number' }))
      }
      const missing = current.filter(r => !incoming.has(r.repair_number) && r.in_latest_import && !r.manual).map(r => r.id)
      for (const part of chunks(missing, 200)) check(await db.from('repair_jobs').update({ in_latest_import: false }).in('id', part))
      const added = rows.filter(r => !known.has(r.repair_number)).length
      return { added, updated: rows.length - added, missing: missing.length }
    },

    async saveRoute(route, name) {
      const r = await db.from('repair_routes').upsert({ route, name: name.trim() }, { onConflict: 'route' })
      if (r.error?.code === '42P01' || /repair_routes/.test(r.error?.message ?? '')) throw new Error('Route names can\'t be saved yet. Run migration_routes.sql in Supabase, then reload this page.')
      check(r)
    },
    async deleteRoute(route) {
      check(await db.from('repair_routes').delete().eq('route', route))
    },

    async addRepair(r) {
      // store the real route, and leave out route_override when unused (works before migration_route_override.sql)
      const { export_route, route_override, ...row } = r
      check(await db.from('repair_jobs').insert({ ...row, route: export_route, ...(route_override !== null ? { route_override } : {}) }))
    },
    async deleteRepair(id) {
      check(await db.from('repair_visits').delete().eq('repair_id', id))
      check(await db.from('repair_jobs').delete().eq('id', id))
    },
    async addDayOff(d) {
      const r = await db.from('repair_days_off').upsert(d, { onConflict: 'person_id,day' })
      if (r.error?.code === '42P01' || /repair_days_off/.test(r.error?.message ?? '')) throw new Error('Vacation days can\'t be saved yet. Run migration_days_off.sql in Supabase, then reload this page.')
      check(r)
    },
    async deleteDayOff(id) { check(await db.from('repair_days_off').delete().eq('id', id)) },
    async loadPlaces() {
      const { data, error } = await db.from('place_cache').select('key,lat,lng')
      if (error) return {} // the table is optional: lookups are still remembered in this browser
      return Object.fromEntries((data as { key: string; lat: number; lng: number }[]).map(r => [r.key, { lat: Number(r.lat), lng: Number(r.lng) }]))
    },
    async savePlace(key, lat, lng) {
      await db.from('place_cache').upsert({ key, lat, lng }).then(() => undefined, () => undefined)
    },
    async markRepairWeek(personId, monday) {
      check(await db.from('assignments').insert({ person_id: personId, week_start: monday, kind: 'repair', job_id: null, solo: false }))
    },
  }
}
