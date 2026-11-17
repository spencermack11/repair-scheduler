import { useSyncExternalStore } from 'react'
import { pickBackend } from './backend'
import type { Data, ImportSummary, RepairPatch, RowEvent, VisitPatch } from './backend/types'
import type { DayOff, ImportedFields, RepairJob, Visit } from './types'
import { newId } from './backend/types'

// One small store for the whole app (same idea as the elevator scheduler's zustand store, without the extra package).

// One all-or-nothing edit of the schedule. Undo is just the opposite change.
export interface Change {
  add: Visit[]
  remove: string[]
  update: { id: string; before: VisitPatch; after: VisitPatch }[]
}
const inverse = (c: Change, removed: Visit[]): Change => ({
  add: removed,
  remove: c.add.map(v => v.id),
  update: c.update.map(u => ({ id: u.id, before: u.after, after: u.before })),
})

export interface Settings {
  dayHours: number // a full day for one mechanic; the day turns red past this
  workDays: 4 | 5 | 6 // Mon–Thu, Mon–Fri or Mon–Sat
  oneDayMax: number // a repair this size or smaller lands on the dropped day in full
  agingDays: number // amber after this many days since requisition, red after twice as many
  inactiveDays: number // flag repairs idle this long
  partners: Record<string, string> // crewmates you set by hand: personId -> partnerId ('' = no crewmate)
}
const SETTINGS_KEY = 'repair-scheduler-settings-v2'
const OLD_SETTINGS_KEY = 'repair-scheduler-settings' // 8h Mon–Fri days; only the flag settings carry over
const DEFAULT_SETTINGS: Settings = { dayHours: 10, workDays: 4, oneDayMax: 16, agingDays: 60, inactiveDays: 30, partners: {} }
function readSettings(): Settings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY)
    if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) }
    const old = JSON.parse(localStorage.getItem(OLD_SETTINGS_KEY) ?? '{}')
    return { ...DEFAULT_SETTINGS, ...(old.agingDays ? { agingDays: old.agingDays } : {}), ...(old.inactiveDays ? { inactiveDays: old.inactiveDays } : {}) }
  } catch { return DEFAULT_SETTINGS }
}

export interface State extends Data {
  loaded: boolean
  error: string | null
  notice: string | null
  undoStack: Change[]
  redoStack: Change[]
  settings: Settings
}

const backend = pickBackend()
export const isDemo = backend.kind === 'demo'
// The published preview runs inside a frame that can't print or download files.
export const inPreview = import.meta.env.VITE_PREVIEW === 'true'

let state: State = {
  groups: [], people: [], managers: [], crewCells: [], crewJobs: [], repairs: [], visits: [], routes: [], daysOff: [],
  loaded: false, error: null, notice: null, undoStack: [], redoStack: [], settings: readSettings(),
}
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach(l => l()) }
export const getState = () => state

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => listeners.delete(fn) },
    () => pick(state),
  )
}

let loading: Promise<void> | null = null
let busy = 0 // edits in flight: a reload that arrives meanwhile waits, so it can't undo what's on screen
let reloadWanted = false
// Bumped on every change made here. A reload that started before your latest click would bring back the old
// value for a moment, so its result is thrown away and a fresh one is fetched instead.
let editSeq = 0
const recentEdits = new Map<string, number>() // row id -> when you last changed it here
const touch = (...ids: string[]) => { editSeq++; const t = Date.now(); for (const id of ids) recentEdits.set(id, t) }
const editedLately = (id: string) => Date.now() - (recentEdits.get(id) ?? 0) < 4000

// Keep the old object for every row that didn't change (and the old list if nothing did), so only what
// actually changed is redrawn.
function reuse<T extends object>(old: T[], next: T[], key: keyof T): T[] {
  const byKey = new Map(old.map(o => [o[key], o] as [unknown, T]))
  let same = old.length === next.length
  const out = next.map((n, i) => {
    const o = byKey.get(n[key])
    if (o && shallowEqual(o, n)) { if (old[i] !== o) same = false; return o }
    same = false
    return n
  })
  return same ? old : out
}
function shallowEqual(a: object, b: object) {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every(k => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

export async function load() {
  if (busy) { reloadWanted = true; return }
  if (loading) return loading
  const seq = editSeq
  loading = (async () => {
    try {
      const d = await backend.load()
      if (seq !== editSeq) { reloadWanted = true; return } // you changed something meanwhile: this data is already old
      set({
        groups: reuse(state.groups, d.groups, 'id'), people: reuse(state.people, d.people, 'id'),
        managers: reuse(state.managers, d.managers, 'name'), crewCells: reuse(state.crewCells, d.crewCells, 'id'),
        crewJobs: reuse(state.crewJobs, d.crewJobs, 'id'), repairs: reuse(state.repairs, d.repairs, 'id'),
        visits: reuse(state.visits, d.visits, 'id'), routes: reuse(state.routes, d.routes, 'route'), daysOff: reuse(state.daysOff, d.daysOff, 'id'), loaded: true,
      })
    } catch (e) {
      set({ error: (e as Error).message, loaded: true })
    } finally {
      loading = null
      if (reloadWanted && !busy) { reloadWanted = false; void load() }
    }
  })()
  return loading
}

// Someone (you, or another scheduler) saved one repair or booked day: put just that row in place.
// Your own saves come back here too; those already match the screen, so nothing redraws.
function applyRow(e: RowEvent) {
  const id = e.type === 'DELETE' ? e.id : e.row.id
  if (editedLately(id)) return // your newer change is on screen; this is the echo of an earlier one
  if (e.table === 'repair_jobs') {
    if (e.type === 'DELETE') { if (state.repairs.some(r => r.id === id)) set({ repairs: state.repairs.filter(r => r.id !== id) }); return }
    const cur = state.repairs.find(r => r.id === id)
    if (cur && shallowEqual(cur, e.row)) return
    set({ repairs: cur ? state.repairs.map(r => (r.id === id ? e.row : r)) : [...state.repairs, e.row] })
  } else {
    if (e.type === 'DELETE') { if (state.visits.some(v => v.id === id)) set({ visits: state.visits.filter(v => v.id !== id) }); return }
    const cur = state.visits.find(v => v.id === id)
    if (cur && shallowEqual(cur, e.row)) return
    set({ visits: cur ? state.visits.map(v => (v.id === id ? e.row : v)) : [...state.visits, e.row] })
  }
}
export const subscribe = () => backend.subscribe(e => (e ? applyRow(e) : void load()))

async function guarded(work: () => Promise<void>) {
  busy++
  try { await work() } catch (e) {
    set({ error: (e as Error).message, undoStack: [], redoStack: [] })
    reloadWanted = true
  } finally {
    busy--
    if (!busy && reloadWanted) { reloadWanted = false; void load() }
  }
}

// Show the result right away, then save it.
async function run(c: Change): Promise<Change> {
  touch(...c.remove, ...c.add.map(v => v.id), ...c.update.map(u => u.id))
  const gone = new Set(c.remove)
  const removed = state.visits.filter(v => gone.has(v.id))
  const upd = new Map(c.update.map(u => [u.id, u.after]))
  set({ visits: state.visits.filter(v => !gone.has(v.id)).map(v => (upd.has(v.id) ? { ...v, ...upd.get(v.id) } : v)).concat(c.add) })
  await guarded(async () => {
    if (c.remove.length) await backend.deleteVisits(c.remove)
    if (c.add.length) await backend.addVisits(c.add)
    if (c.update.length) await backend.updateVisits(c.update.map(u => ({ id: u.id, patch: u.after })))
  })
  return inverse(c, removed)
}

const MAX_UNDO = 40
export async function apply(c: Change) {
  if (!c.add.length && !c.remove.length && !c.update.length) return
  const inv = await run(c)
  set({ undoStack: [...state.undoStack, inv].slice(-MAX_UNDO), redoStack: [] })
}
export async function undo() {
  const c = state.undoStack[state.undoStack.length - 1]
  if (!c) return
  set({ undoStack: state.undoStack.slice(0, -1) })
  const inv = await run(c)
  set({ redoStack: [...state.redoStack, inv] })
}
export async function redo() {
  const c = state.redoStack[state.redoStack.length - 1]
  if (!c) return
  set({ redoStack: state.redoStack.slice(0, -1) })
  const inv = await run(c)
  set({ undoStack: [...state.undoStack, inv] })
}

// A visit edit, expressed as a Change so it can be undone.
export function updateVisit(id: string, after: VisitPatch) {
  const v = state.visits.find(x => x.id === id)
  if (!v) return
  const before = Object.fromEntries(Object.keys(after).map(k => [k, v[k as keyof Visit]])) as VisitPatch
  return apply({ add: [], remove: [], update: [{ id, before, after }] })
}

export async function updateRepair(id: string, patch: RepairPatch) {
  touch(id)
  set({ repairs: state.repairs.map(r => {
    if (r.id !== id) return r
    const next = { ...r, ...patch }
    if ('route' in patch) next.export_route = patch.route ?? null // editing a hand-added repair's own route
    next.route = next.route_override ?? next.export_route
    return next
  }) })
  // only the stored route goes to the database (route = the repair's own route, route_override = your pick)
  const { export_route: _e, ...rest } = patch
  const toSave = 'route' in patch ? rest : (({ route: _r, ...x }) => x)(rest)
  await guarded(() => backend.updateRepair(id, toSave))
}

// A repair added by hand. Returns an error message, or null when saved.
export async function addRepair(r: RepairJob): Promise<string | null> {
  if (state.repairs.some(x => x.repair_number.toLowerCase() === r.repair_number.toLowerCase())) return `Repair ${r.repair_number} already exists.`
  touch(r.id)
  set({ repairs: [...state.repairs, r] })
  try { await backend.addRepair(r); return null } catch (e) {
    set({ repairs: state.repairs.filter(x => x.id !== r.id) })
    return (e as Error).message
  }
}
export async function deleteRepair(id: string) {
  touch(id, ...state.visits.filter(v => v.repair_id === id).map(v => v.id))
  set({ repairs: state.repairs.filter(r => r.id !== id), visits: state.visits.filter(v => v.repair_id !== id), undoStack: [], redoStack: [] })
  await guarded(() => backend.deleteRepair(id))
}

export async function importRepairs(rows: ImportedFields[]): Promise<ImportSummary | null> {
  let out: ImportSummary | null = null
  await guarded(async () => { out = await backend.importRepairs(rows, state.repairs) })
  reloadWanted = false
  await load()
  return out
}

export async function markRepairWeek(personId: string, monday: string) {
  await guarded(() => backend.markRepairWeek(personId, monday))
  await load()
}

export const loadPlaces = () => backend.loadPlaces().catch(() => ({}))
export const savePlace = (key: string, lat: number, lng: number) => backend.savePlace(key, lat, lng).catch(() => undefined)

export async function saveRoute(route: number, name: string) {
  set({ routes: [...state.routes.filter(r => r.route !== route), { route, name: name.trim() }].sort((a, b) => a.route - b.route) })
  await guarded(() => backend.saveRoute(route, name))
}
export async function deleteRoute(route: number) {
  set({ routes: state.routes.filter(r => r.route !== route) })
  await guarded(() => backend.deleteRoute(route))
}

// Mark one mechanic off (vacation) on one day, or clear it. Returns true when the day is now off.
export async function toggleDayOff(personId: string, day: string): Promise<boolean> {
  const cur = state.daysOff.find(o => o.person_id === personId && o.day === day)
  if (cur) {
    touch(cur.id)
    set({ daysOff: state.daysOff.filter(o => o.id !== cur.id) })
    await guarded(() => backend.deleteDayOff(cur.id))
    return false
  }
  const row: DayOff = { id: newId(), person_id: personId, day, note: null }
  touch(row.id)
  set({ daysOff: [...state.daysOff, row] })
  await guarded(() => backend.addDayOff(row))
  return true
}

export function setSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch }
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch { /* storage off */ }
  set({ settings })
}
export const dismissError = () => set({ error: null })
let noticeTimer: ReturnType<typeof setTimeout>
export function notify(text: string) {
  clearTimeout(noticeTimer)
  set({ notice: text })
  noticeTimer = setTimeout(() => set({ notice: null }), 5000)
}
