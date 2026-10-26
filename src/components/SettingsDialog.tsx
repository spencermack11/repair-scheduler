import { useState } from 'react'
import { resetDemo } from '../backend/demo'
import { deleteRoute, isDemo, saveRoute, setSettings, useStore } from '../store'
import { Modal } from './bits'

// Saved in this browser only.
export default function SettingsDialog({ onClose }: { onClose: () => void }) {
  const s = useStore(x => x.settings)
  const [sure, setSure] = useState(false)
  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Number(v) || min))
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <label className="flex items-center justify-between gap-4">
          <span>Hours in a work day<span className="block text-xs text-stone-500">Per mechanic. A day turns red past this. You can always book more.</span></span>
          <input id="set-day-hours" type="number" min={1} max={24} step={0.5} value={s.dayHours} onChange={e => setSettings({ dayHours: num(e.target.value, 1, 24) })} className="w-20 rounded border border-stone-300 px-2 py-1" />
        </label>
        <label className="flex items-center justify-between gap-4">
          <span>Work days<span className="block text-xs text-stone-500">Other days still show when something is booked on them.</span></span>
          <select id="set-work-days" value={s.workDays} onChange={e => setSettings({ workDays: Number(e.target.value) as 4 | 5 | 6 })} className="rounded border border-stone-300 bg-white px-2 py-1">
            <option value={4}>Mon–Thu</option>
            <option value={5}>Mon–Fri</option>
            <option value={6}>Mon–Sat</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-4">
          <span>Book in one day when up to (hours)<span className="block text-xs text-stone-500">Dropping a repair this size or smaller puts all of it on that day. Bigger ones fill the day and offer to spread the rest.</span></span>
          <input id="set-one-day" type="number" min={1} max={24} step={0.5} value={s.oneDayMax} onChange={e => setSettings({ oneDayMax: num(e.target.value, 1, 24) })} className="w-20 rounded border border-stone-300 px-2 py-1" />
        </label>
        <label className="flex items-center justify-between gap-4">
          <span>Flag repairs older than (days)<span className="block text-xs text-stone-500">Amber at this age, red at twice it. Counted from the requisition date.</span></span>
          <input type="number" min={1} max={365} value={s.agingDays} onChange={e => setSettings({ agingDays: num(e.target.value, 1, 365) })} className="w-20 rounded border border-stone-300 px-2 py-1" />
        </label>
        <label className="flex items-center justify-between gap-4">
          <span>Flag repairs idle for (days)<span className="block text-xs text-stone-500">Uses the export's days of inactivity.</span></span>
          <input type="number" min={1} max={365} value={s.inactiveDays} onChange={e => setSettings({ inactiveDays: num(e.target.value, 1, 365) })} className="w-20 rounded border border-stone-300 px-2 py-1" />
        </label>
        <RoutesEditor />
        {isDemo && (
          <div className="rounded border border-amber-300 bg-amber-50 p-3">
            <p className="mb-2 text-amber-900">Demo mode: everything is saved in this browser only.</p>
            {sure ? (
              <span className="flex flex-wrap items-center gap-2">
                <span>Clear everything booked here and start over?</span>
                <button className="btn bg-red-700 text-white hover:bg-red-800" onClick={() => { resetDemo(); location.reload() }}>Reset demo</button>
                <button className="btn" onClick={() => setSure(false)}>Cancel</button>
              </span>
            ) : <button className="btn" onClick={() => setSure(true)}>Reset demo…</button>}
          </div>
        )}
      </div>
    </Modal>
  )
}

// Route number -> mechanic name, shared with everyone (stored in Supabase).
function RoutesEditor() {
  const routes = useStore(x => x.routes)
  const repairs = useStore(x => x.repairs)
  const [num, setNum] = useState('')
  const [name, setName] = useState('')
  // routes that appear on repairs but have no name yet
  const unnamed = [...new Set(repairs.map(r => r.route).filter((r): r is number => r !== null))].filter(r => !routes.some(x => x.route === r && x.name.trim())).sort((a, b) => a - b)
  const add = () => {
    const n = Number(num)
    if (!Number.isInteger(n) || n <= 0 || !name.trim()) return
    void saveRoute(n, name)
    setNum(''); setName('')
  }
  return (
    <section className="space-y-2 border-t border-stone-200 pt-4">
      <h3 className="font-semibold">Routes</h3>
      <p className="text-xs text-stone-500">Route numbers show as these names everywhere. Changes are shared with everyone.</p>
      <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto rounded border border-stone-200">
        {routes.map(r => <RouteRow key={r.route} route={r.route} name={r.name} />)}
      </ul>
      {!!unnamed.length && <p className="text-xs text-amber-800">Routes on repairs with no name yet: {unnamed.join(', ')}</p>}
      <div className="flex gap-2">
        <input id="new-route-num" value={num} onChange={e => setNum(e.target.value)} inputMode="numeric" placeholder="Route #" aria-label="New route number" className="w-24 rounded border border-stone-300 px-2 py-1" />
        <input id="new-route-name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="Mechanic name" aria-label="New route mechanic" className="min-w-0 flex-1 rounded border border-stone-300 px-2 py-1" />
        <button className="btn" onClick={add} disabled={!num || !name.trim()}>Add</button>
      </div>
    </section>
  )
}

function RouteRow({ route, name }: { route: number; name: string }) {
  const [v, setV] = useState(name)
  const [sure, setSure] = useState(false)
  return (
    <li className="flex items-center gap-2 px-2 py-1">
      <span className="w-12 text-right tabular-nums text-stone-500">{route}</span>
      <input value={v} onChange={e => setV(e.target.value)} onBlur={() => { if (v.trim() && v.trim() !== name) void saveRoute(route, v); else setV(name) }}
        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label={`Mechanic for route ${route}`}
        className="min-w-0 flex-1 rounded border border-transparent px-1.5 py-0.5 hover:border-stone-200 focus:border-stone-300" />
      {sure ? (
        <>
          <button className="rounded bg-red-700 px-1.5 text-xs text-white" onClick={() => void deleteRoute(route)}>Remove</button>
          <button className="text-xs text-stone-500" onClick={() => setSure(false)}>Keep</button>
        </>
      ) : <button className="rounded px-1.5 text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label={`Remove route ${route}`} onClick={() => setSure(true)}>✕</button>}
    </li>
  )
}
