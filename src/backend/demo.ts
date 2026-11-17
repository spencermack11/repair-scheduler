import { DEFAULT_MANAGERS } from '../lib/colors'
import { addDays, mondayOf, today } from '../lib/dates'
import { readRepairExport } from '../lib/importer'
import { isDone } from '../lib/calc'
import { DEFAULT_ROUTES } from '../lib/routes'
import type { CrewCell, CrewJob, Group, ImportedFields, Person, RepairJob, Visit } from '../types'
import { DEMO_CSV } from './demoSeed'
import { newId, withRoute, type Backend, type Data, type RowEvent } from './types'

// Demo mode: runs with no database (used when VITE_SUPABASE_URL is not set).
// Everything is kept in this browser only, with made-up mechanics, so the app can be tried safely.

const KEY = 'repair-scheduler-demo-v2' // v2: two-person crews

const fromImport = (r: ImportedFields, now: string): RepairJob => ({
  ...r, id: newId(), in_latest_import: true, manual: false, last_import_at: now, priority: false, parts_ready: null, owner: null, route_override: null, export_route: r.route, hidden: false, notes: null,
})

function seed(): Data {
  // Six two-person crews, like the real crew grid.
  const crews: [string, string, string][] = [
    ['Repair 1', 'Alex (demo)', 'Blake (demo)'], ['Repair 2', 'Casey (demo)', 'Drew (demo)'],
    ['Metro Mod', 'Emery (demo)', 'Finn (demo)'], ['Metro Service', 'Gray (demo)', 'Harper (demo)'],
    ['North Mod', 'Jordan (demo)', 'Kai (demo)'], ['South Mod', 'Logan (demo)', 'Morgan (demo)'],
  ]
  const groups: Group[] = crews.map(([n], i) => ({ id: 'g' + (i + 1), name: n, sort: i + 1 }))
  const people: Person[] = crews.flatMap(([, a, b], i) => [a, b].map((n, k) => ({ id: `p${i * 2 + k + 1}`, name: n, group_id: 'g' + (i + 1), sort: i * 2 + k })))
  const crewJobs: CrewJob[] = [
    { id: 'j1', job_number: 'HR176806', description: 'Modernization (demo)' },
    { id: 'j2', job_number: 'TR175890', description: 'New construction (demo)' },
  ]
  // The crew grid for the next 8 weeks: the two repair crews on Repair, the others on jobs with a repair week now and then.
  const mon = mondayOf(today())
  const crewCells: CrewCell[] = []
  for (let w = -1; w < 8; w++) {
    const week = addDays(mon, 7 * w)
    people.forEach((p, i) => {
      const g = Math.floor(i / 2)
      let kind: CrewCell['kind'] = 'job'
      let job: string | null = g % 2 ? 'j1' : 'j2'
      if (g < 2 || (g + w) % 4 === 0) { kind = 'repair'; job = null }
      if (p.id === 'p4' && w === 1) { kind = 'vacation'; job = null }
      crewCells.push({ id: `c${w}-${p.id}`, person_id: p.id, week_start: week, kind, job_id: job })
    })
  }
  const now = new Date().toISOString()
  const repairs = readRepairExport(DEMO_CSV).rows.map(r => fromImport(r, now))
  // A few Assigned repairs already on this week's schedule, split between crewmates, so the grid isn't empty.
  const visits: Visit[] = []
  const freeCrews = [0, 1, 2, 3, 4, 5].filter(g => crewCells.some(c => c.person_id === `p${g * 2 + 1}` && c.week_start === mon && c.kind === 'repair'))
  const load = new Map<string, number>()
  let k = 0
  const start = Math.min(3, Math.max(0, (new Date().getDay() + 6) % 7)) // today's weekday (Mon = 0), Thu at the latest
  for (const r of repairs.filter(x => /assign/i.test(x.stage_rs ?? '') && !isDone(x) && x.est_hours > 8).slice(0, 10)) {
    const g = freeCrews[k++ % freeCrews.length]
    const pair = [`p${g * 2 + 1}`, `p${g * 2 + 2}`]
    let left = Math.min(r.est_hours, 40)
    for (let d = start; d < start + 4 && left > 0; d++) {
      const day = addDays(mon, d < 4 ? d : d + 3) // past Thursday rolls over to next Monday
      const used = load.get(pair[0] + day) ?? 0
      const each = Math.min(left / 2, 10 - used)
      if (each <= 0) continue
      for (const pid of pair) visits.push({ id: newId(), repair_id: r.id, person_id: pid, day, hours: each, sort: visits.length, note: null })
      load.set(pair[0] + day, used + each)
      left -= each * 2
    }
  }
  repairs.filter(x => /pending|parts/i.test(x.stage_rs ?? '')).slice(0, 3).forEach(x => { x.priority = true })
  return { groups, people, managers: DEFAULT_MANAGERS, crewCells, crewJobs, repairs, visits, routes: structuredClone(DEFAULT_ROUTES), daysOff: [] }
}

export function demoBackend(): Backend {
  let data: Data
  try {
    const saved = localStorage.getItem(KEY)
    data = saved ? JSON.parse(saved) : seed()
  } catch { data = seed() }
  for (const r of data.repairs) { if (r.parts_ready === undefined) r.parts_ready = null; if (r.owner === undefined) r.owner = null }
  if (!data.daysOff) data.daysOff = []
  if (!data.routes) data.routes = structuredClone(DEFAULT_ROUTES) // demo saved before route names existed
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* storage off: keep it in memory */ } }
  save()
  const listeners = new Set<(e: RowEvent | null) => void>()
  const done = async () => { save() }

  return {
    kind: 'demo',
    async load() { const d = structuredClone(data); return { ...d, repairs: d.repairs.map(withRoute) } },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async addVisits(v) { data.visits.push(...structuredClone(v)); return done() },
    async updateVisits(changes) {
      const byId = new Map(changes.map(c => [c.id, c.patch]))
      data.visits = data.visits.map(v => (byId.has(v.id) ? { ...v, ...byId.get(v.id) } : v))
      return done()
    },
    async deleteVisits(ids) { const s = new Set(ids); data.visits = data.visits.filter(v => !s.has(v.id)); return done() },
    async updateRepair(id, patch) { data.repairs = data.repairs.map(r => (r.id === id ? { ...r, ...patch } : r)); return done() },
    async importRepairs(rows) {
      const now = new Date().toISOString()
      const byNum = new Map(data.repairs.map(r => [r.repair_number, r]))
      const incoming = new Set(rows.map(r => r.repair_number))
      let added = 0
      let missing = 0
      for (const r of rows) {
        const cur = byNum.get(r.repair_number)
        if (cur) Object.assign(cur, r, { in_latest_import: true, manual: false, last_import_at: now })
        else { data.repairs.push(fromImport(r, now)); added++ }
      }
      for (const r of data.repairs) if (!incoming.has(r.repair_number) && r.in_latest_import && !r.manual) { r.in_latest_import = false; missing++ }
      await done()
      return { added, updated: rows.length - added, missing }
    },
    async saveRoute(route, name) {
      data.routes = [...data.routes.filter(r => r.route !== route), { route, name: name.trim() }].sort((a, b) => a.route - b.route)
      return done()
    },
    async deleteRoute(route) { data.routes = data.routes.filter(r => r.route !== route); return done() },
    async addRepair(r) { const { export_route, ...row } = structuredClone(r); data.repairs.push({ ...row, route: export_route } as typeof r); return done() },
    async deleteRepair(id) { data.repairs = data.repairs.filter(r => r.id !== id); data.visits = data.visits.filter(v => v.repair_id !== id); return done() },
    async addDayOff(x) { data.daysOff = [...data.daysOff.filter(o => !(o.person_id === x.person_id && o.day === x.day)), structuredClone(x)]; return done() },
    async deleteDayOff(id) { data.daysOff = data.daysOff.filter(o => o.id !== id); return done() },
    async loadPlaces() { return {} },
    async savePlace() { /* demo: remembered in this browser only */ },
    async markRepairWeek(personId, monday) {
      data.crewCells.push({ id: newId(), person_id: personId, week_start: monday, kind: 'repair', job_id: null })
      return done()
    },
  }
}

export function resetDemo() { try { localStorage.removeItem(KEY) } catch { /* nothing saved */ } }
