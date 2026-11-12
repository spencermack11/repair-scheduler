import { useCallback, useEffect, useMemo, useState } from 'react'
import Queue from './components/Queue'
import WeekGrid, { type RowsMode } from './components/WeekGrid'
import JobDrawer from './components/JobDrawer'
import RepairsTable from './components/RepairsTable'
import RouteRepairs from './components/RouteRepairs'
import RepairMap from './components/RepairMap'
import Summary from './components/Summary'
import ImportDialog from './components/ImportDialog'
import PrintWeek from './components/PrintWeek'
import AutoSchedule from './components/AutoSchedule'
import SettingsDialog from './components/SettingsDialog'
import RepairForm from './components/RepairForm'
import MechanicView from './components/MechanicView'
import { DerivedProvider, useDerived } from './derived'
import { addDays, mondayOf, weekLabel } from './lib/dates'
import { fmtHrs, fmtMoney, round, visitValue } from './lib/calc'
import { dismissError, inPreview, isDemo, load, notify, redo, subscribe, undo, useStore } from './store'

type View = 'schedule' | 'routes' | 'map' | 'repairs' | 'summary'

export default function App() {
  const loaded = useStore(s => s.loaded)
  useEffect(() => { void load(); return subscribe() }, [])
  // ?route=305 opens that route mechanic's read-only list (the link sent from Route repairs)
  const routeParam = Number(new URLSearchParams(location.search).get('route'))
  if (!loaded) return <p className="p-6">Loading…</p>
  if (Number.isInteger(routeParam) && routeParam > 0) return <DerivedProvider><MechanicView route={routeParam} /></DerivedProvider>
  return <DerivedProvider><Shell /></DerivedProvider>
}

function Shell() {
  const d = useDerived()
  const error = useStore(s => s.error)
  const notice = useStore(s => s.notice)
  const undoStack = useStore(s => s.undoStack)
  const redoStack = useStore(s => s.redoStack)
  const repairsCount = useStore(s => s.repairs.length)
  const { workDays } = useStore(s => s.settings)

  const [view, setView] = useState<View>('schedule')
  const [monday, setMonday] = useState(d.thisMonday)
  const [rowsMode, setRowsMode] = useState<RowsMode>(() => { try { return (localStorage.getItem('repair-scheduler-rows') as RowsMode) || 'repair' } catch { return 'repair' } })
  const [open, setOpen] = useState<{ id: string; visit?: string } | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'import' | 'settings' | 'print' | 'auto' | null>(null)
  const [form, setForm] = useState<{ editId?: string } | null>(null) // new or edit repair
  const [queueOpen, setQueueOpen] = useState(true)

  const openJob = useCallback((id: string, visit?: string) => setOpen({ id, visit }), [])
  const closeJob = useCallback(() => setOpen(null), [])
  const goToWeek = useCallback((m: string) => { setMonday(mondayOf(m)); setView('schedule') }, [])
  const setRows = (m: RowsMode) => { setRowsMode(m); try { localStorage.setItem('repair-scheduler-rows', m) } catch { /* storage off */ } }

  // Ctrl+Z / Ctrl+Y (Cmd on a Mac), like the crew grid
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable]')) return
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); void undo() }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); void redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const tabs: { k: View; t: string }[] = [{ k: 'schedule', t: 'Schedule' }, { k: 'routes', t: 'Route repairs' }, { k: 'map', t: 'Map' }, { k: 'repairs', t: 'All repairs' }, { k: 'summary', t: 'Summary' }]

  return (
    <>
      <div className="app-shell flex h-full flex-col bg-stone-100 text-stone-900">
        {isDemo && (
          <div className="bg-amber-100 px-4 py-1 text-xs text-amber-900">
            Demo mode: sample mechanics and crew weeks, saved in this browser only. Connect Supabase (see README) to use your real crews and share the schedule.
          </div>
        )}
        <header className="flex flex-wrap items-center gap-2 border-b border-stone-300 bg-white px-3 py-1.5">
          <h1 className="mr-1 text-base font-semibold">Repair schedule</h1>
          <div className="flex">
            {tabs.map(x => (
              <button key={x.k} onClick={() => setView(x.k)} aria-pressed={view === x.k}
                className={`btn -ml-px first:ml-0 first:rounded-r-none last:rounded-l-none [&:not(:first-child):not(:last-child)]:rounded-none ${view === x.k ? 'bg-stone-900 text-white hover:bg-stone-800' : ''}`}>{x.t}</button>
            ))}
          </div>
          {view === 'schedule' && (
            <>
              <div className="ml-1 flex items-center gap-1">
                <button className="btn" onClick={() => setMonday(m => addDays(m, -7))} aria-label="Previous week">‹</button>
                <button className="btn font-medium" onClick={() => setMonday(d.thisMonday)}>This week</button>
                <button className="btn" onClick={() => setMonday(m => addDays(m, 7))} aria-label="Next week">›</button>
                <input type="date" value={monday} onChange={e => e.target.value && setMonday(mondayOf(e.target.value))} className="rounded border border-stone-300 px-1.5 py-0.5 text-sm" aria-label="Go to week" />
              </div>
              <span className="text-sm font-medium">{weekLabel(monday, workDays)}</span>
              <div className="flex text-sm">
                <button onClick={() => setRows('repair')} className={`btn rounded-r-none ${rowsMode === 'repair' ? 'bg-stone-900 text-white hover:bg-stone-800' : ''}`} title="Only people on a Repair week, or with repairs booked">Repair week</button>
                <button onClick={() => setRows('all')} className={`btn -ml-px rounded-l-none ${rowsMode === 'all' ? 'bg-stone-900 text-white hover:bg-stone-800' : ''}`} title="Every mechanic">Everyone</button>
              </div>
              <button className="btn font-medium" onClick={() => setDialog('auto')} title="Fill the open days of everyone on a Repair week: hot first, then oldest, keeping each crew in one area. Shows the plan before booking.">✨ Auto schedule</button>
              <button className="btn md:hidden" onClick={() => setQueueOpen(v => !v)}>{queueOpen ? 'Hide list' : 'Show list'}</button>
            </>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button className="btn disabled:opacity-40" disabled={!undoStack.length} onClick={() => void undo()} title="Undo (Ctrl+Z)">Undo</button>
            <button className="btn disabled:opacity-40" disabled={!redoStack.length} onClick={() => void redo()} title="Redo (Ctrl+Y)">Redo</button>
            {view === 'schedule' && <button className="btn" onClick={() => setDialog('print')}>{inPreview ? 'Mechanic sheets' : 'Print week'}</button>}
            <button className="btn font-medium" onClick={() => setDialog('import')}>Import</button>
            <button className="btn" onClick={() => setDialog('settings')} aria-label="Settings">Settings</button>
          </div>
        </header>
        {view === 'schedule' && <WeekStats monday={monday} />}
        {error && (
          <div className="flex items-center gap-3 bg-red-700 px-4 py-2 text-sm text-white">
            {error}
            <button className="ml-auto underline" onClick={dismissError}>Dismiss</button>
          </div>
        )}

        {view === 'schedule' && (
          !repairsCount && !isDemo ? <EmptyStart onImport={() => setDialog('import')} onNew={() => setForm({})} /> : (
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              <div className={`${queueOpen ? 'flex' : 'hidden'} max-h-[45vh] min-h-0 md:flex md:max-h-none`}>
                <Queue onOpen={id => openJob(id)} armed={armed} onArm={setArmed} onNew={() => setForm({})} />
              </div>
              <WeekGrid monday={monday} rowsMode={rowsMode} onOpen={openJob} armed={armed} onArm={setArmed} />
            </div>
          )
        )}
        {view === 'map' && <RepairMap onOpen={id => openJob(id)} />}
        {view === 'routes' && <RouteRepairs onOpen={id => openJob(id)} />}
        {view === 'repairs' && <RepairsTable onOpen={id => openJob(id)} onNew={() => setForm({})} />}
        {view === 'summary' && <Summary onGoToWeek={goToWeek} />}

        {notice && <div role="status" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-stone-900 px-4 py-2 text-sm text-white shadow-lg">{notice}</div>}
      </div>

      {open && <JobDrawer repairId={open.id} focusVisit={open.visit} onClose={closeJob} onGoToWeek={goToWeek} onEdit={id => setForm({ editId: id })} />}
      {form && <RepairForm editId={form.editId} onClose={() => setForm(null)} onSaved={id => { setForm(null); notify(form.editId ? 'Repair saved.' : 'Repair added. Book time below or drag it onto a day.'); setOpen({ id }) }} />}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'print' && <PrintWeek monday={monday} onClose={() => setDialog(null)} />}
      {dialog === 'auto' && <AutoSchedule monday={monday} onClose={() => setDialog(null)} />}
    </>
  )
}

// Week at a glance: capacity from the crew grid's Repair weeks against what's booked.
function WeekStats({ monday }: { monday: string }) {
  const d = useDerived()
  const visits = useStore(s => s.visits)
  const people = useStore(s => s.people)
  const { dayHours, workDays } = useStore(s => s.settings)
  const s = useMemo(() => {
    const end = addDays(monday, 6)
    const vs = visits.filter(v => v.day >= monday && v.day <= end)
    const repairPeople = people.filter(p => d.crewWeek(p.id, monday)?.kind === 'repair').length
    const cap = repairPeople * workDays * dayHours
    const booked = round(vs.reduce((t, v) => t + v.hours, 0))
    const value = vs.reduce((t, v) => t + visitValue(d.repairById.get(v.repair_id), v.hours), 0)
    return { cap, booked, value, repairPeople, jobs: new Set(vs.map(v => v.repair_id)).size, towns: new Set(vs.map(v => d.repairById.get(v.repair_id)?.town).filter(Boolean)).size }
  }, [visits, people, monday, d, dayHours, workDays])
  const pct = s.cap ? Math.round((s.booked / s.cap) * 100) : 0
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-stone-300 bg-stone-50 px-3 py-1 text-xs text-stone-700 tabular-nums">
      <span><b>{s.repairPeople}</b> on Repair week</span>
      <span title="Repair-week people × days × hours in a day"><b>{fmtHrs(s.booked)}</b> booked of {fmtHrs(s.cap)} capacity{s.cap ? ` (${pct}%)` : ''}</span>
      <span><b>{s.jobs}</b> repairs in <b>{s.towns}</b> towns</span>
      <span title="Repair amounts pro-rated by booked hours">≈ <b>{fmtMoney(s.value)}</b> of work</span>
      <span className="ml-auto hidden text-stone-500 lg:inline">Drag a repair onto a day · drag chips to move · Ctrl/Alt-drag to copy · click for details</span>
    </div>
  )
}

function EmptyStart({ onImport, onNew }: { onImport: () => void; onNew: () => void }) {
  return (
    <div className="m-auto max-w-md p-8 text-center">
      <h2 className="mb-2 text-lg font-semibold">No repairs loaded yet</h2>
      <p className="mb-4 text-sm text-stone-600">Import the repair export CSV to get started. Re-import it whenever you pull a fresh one: your schedule and notes are kept.</p>
      <button className="btn bg-stone-900 font-medium text-white hover:bg-stone-800" onClick={onImport}>Import repair export</button>
      <button className="btn ml-2" onClick={onNew}>Add a repair by hand</button>
    </div>
  )
}
