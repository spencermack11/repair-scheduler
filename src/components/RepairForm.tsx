import { useMemo, useState } from 'react'
import { newId } from '../backend/types'
import { round } from '../lib/calc'
import { today } from '../lib/dates'
import { useDerived } from '../derived'
import { addRepair, updateRepair, useStore } from '../store'
import { normTown } from '../lib/importer'
import { Modal } from './bits'
import type { RepairJob } from '../types'

// Add a repair by hand, or edit one that was added by hand.
// Repair number is optional: leave it blank and one is made up (M1001, M1002…). If you enter the real repair number,
// the next import that includes it fills in the export's details and keeps your booked days.


function nextManualNumber(repairs: RepairJob[]) {
  let max = 1000
  for (const r of repairs) { const m = r.repair_number.match(/^M(\d+)$/i); if (m) max = Math.max(max, Number(m[1])) }
  return `M${max + 1}`
}

export default function RepairForm({ editId, onClose, onSaved }: { editId?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const repairs = useStore(s => s.repairs)
  const routes = useStore(s => s.routes)
  const d = useDerived()
  const cur = editId ? d.repairById.get(editId) : undefined
  const reps = useMemo(() => [...new Set(repairs.map(r => r.sales_rep).filter((x): x is string => !!x))].sort(), [repairs])
  const towns = useMemo(() => [...new Set(repairs.map(r => r.town).filter((x): x is string => !!x))].sort(), [repairs])

  const [f, setF] = useState({
    repair_number: cur?.repair_number ?? '',
    building: cur?.building ?? '',
    unit: cur?.unit ?? '',
    work_type: cur?.work_type ?? '',
    quote: cur?.quote ?? '',
    customer_number: cur?.customer_number ?? '',
    town: cur?.town ?? '',
    state: cur?.state ?? 'MN',
    route: (cur ? cur.export_route : null)?.toString() ?? '',
    sales_rep: cur?.sales_rep ?? '',
    req_date: cur?.req_date ?? today(),
    amount: cur ? String(cur.amount) : '',
    est_hours: cur ? String(cur.est_hours) : '',
    act_hours: cur ? String(cur.act_hours) : '0',
    ready: cur ? (cur.parts_ready ?? /^(ready|assign)/i.test(cur.stage_rs ?? '')) : false,
    mc_done: (cur?.stage_mc ?? '').toLowerCase().startsWith('complete'),
    notes: cur?.notes ?? '',
    owner: (cur?.owner ?? '') as '' | 'route' | 'crew',
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string | boolean) => setF(x => ({ ...x, [k]: v }))
  const up = (s: string) => s.trim().toUpperCase()
  const nil = (s: string) => (s.trim() ? s.trim() : null)
  const num = (s: string) => { const n = Number(s.replace(/[$,\s]/g, '')); return Number.isFinite(n) && n >= 0 ? round(n) : 0 }

  const save = async () => {
    if (!f.building.trim()) { setError('Enter the building or customer name.'); return }
    const routeNum = f.route.trim() ? Number(f.route) : null
    if (routeNum !== null && !Number.isInteger(routeNum)) { setError('Route should be a number, like 305.'); return }
    const fields = {
      repair_number: f.repair_number.trim() || nextManualNumber(repairs),
      building: up(f.building), unit: nil(up(f.unit)), work_type: up(f.work_type), quote: nil(f.quote),
      customer_number: nil(f.customer_number), town: nil(normTown(up(f.town))), state: nil(up(f.state)), route: routeNum,
      sales_rep: nil(f.sales_rep), req_date: f.req_date || null,
      amount: num(f.amount), est_hours: num(f.est_hours), act_hours: num(f.act_hours),
      parts_ready: f.ready, stage_rs: f.ready ? 'Ready' : 'Pending', stage_mc: f.mc_done ? 'Complete' : 'Pending',
      notes: nil(f.notes),
      owner: f.owner || null,
    }
    setBusy(true)
    if (cur) {
      if (fields.repair_number.toLowerCase() !== cur.repair_number.toLowerCase() && repairs.some(r => r.repair_number.toLowerCase() === fields.repair_number.toLowerCase())) {
        setBusy(false); setError(`Repair ${fields.repair_number} already exists.`); return
      }
      await updateRepair(cur.id, fields)
      setBusy(false); onSaved(cur.id); return
    }
    const r: RepairJob = {
      id: newId(), ...fields, export_route: fields.route, route_override: null, days_inactive: null, stage_sc: 'Pending', stage_cc: 'Pending', stage_ac: 'Pending',
      in_latest_import: true, manual: true, last_import_at: null, priority: false, hidden: false,
    }
    const err = await addRepair(r)
    setBusy(false)
    if (err) setError(err)
    else onSaved(r.id)
  }

  const input = 'w-full rounded border border-stone-300 px-2 py-1 text-sm'
  const label = 'flex min-w-0 flex-col gap-0.5 text-xs text-stone-600'
  const routeName = f.route.trim() ? d.routeName(Number(f.route)) : null

  return (
    <Modal title={cur ? `Edit repair ${cur.repair_number}` : 'New repair'} onClose={onClose}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save() }}>
        <div className="grid grid-cols-2 gap-3">
          <label className={`${label} col-span-2`}>Building / customer *
            <input id="rf-building" autoFocus value={f.building} onChange={e => set('building', e.target.value)} className={input} placeholder="e.g. Southdale Office Center" />
          </label>
          <label className={`${label} col-span-2`}>Work type
            <input id="rf-work" value={f.work_type} onChange={e => set('work_type', e.target.value)} className={input} placeholder="e.g. Replace door operator" />
          </label>
          <label className={label}>Unit
            <input id="rf-unit" value={f.unit} onChange={e => set('unit', e.target.value)} className={input} placeholder="e.g. MN05450" />
          </label>
          <label className={label}>Repair number
            <input id="rf-number" value={f.repair_number} onChange={e => set('repair_number', e.target.value)} className={input} placeholder={`Blank = ${nextManualNumber(repairs)}`} />
          </label>
          <label className={label}>Town
            <input id="rf-town" list="rf-towns" value={f.town} onChange={e => set('town', e.target.value)} className={input} />
            <datalist id="rf-towns">{towns.map(t => <option key={t} value={t} />)}</datalist>
          </label>
          <label className={label}>State
            <input id="rf-state" value={f.state} maxLength={2} onChange={e => set('state', e.target.value)} className={input} />
          </label>
          <label className={label}>Route
            <input id="rf-route" list="rf-routes" inputMode="numeric" value={f.route} onChange={e => set('route', e.target.value)} className={input} />
            <datalist id="rf-routes">{routes.map(r => <option key={r.route} value={r.route}>{r.name}</option>)}</datalist>
            <span className="text-[11px] text-stone-500">{routeName ?? ' '}</span>
          </label>
          <label className={label}>Sales rep
            <input id="rf-rep" list="rf-reps" value={f.sales_rep} onChange={e => set('sales_rep', e.target.value)} className={input} />
            <datalist id="rf-reps">{reps.map(r => <option key={r} value={r} />)}</datalist>
          </label>
          <label className={label}>Estimated hours
            <input id="rf-est" type="number" min="0" step="0.5" value={f.est_hours} onChange={e => set('est_hours', e.target.value)} className={input} />
          </label>
          <label className={label}>Amount ($)
            <input id="rf-amount" inputMode="decimal" value={f.amount} onChange={e => set('amount', e.target.value)} className={input} placeholder="0" />
          </label>
          <label className={label}>Requisition date
            <input id="rf-req" type="date" value={f.req_date} onChange={e => set('req_date', e.target.value)} className={input} />
          </label>
          <label className="flex items-center gap-1.5 self-end pb-1.5 text-sm">
            <input id="rf-ready" type="checkbox" checked={f.ready} onChange={e => set('ready', e.target.checked)} /> Ready (parts in house)
          </label>
          <label className={label}>Quote
            <input id="rf-quote" value={f.quote} onChange={e => set('quote', e.target.value)} className={input} />
          </label>
          <label className={label}>Customer #
            <input id="rf-cust" value={f.customer_number} onChange={e => set('customer_number', e.target.value)} className={input} />
          </label>
          {cur && (
            <>
              <label className={label}>Actual hours worked
                <input id="rf-act" type="number" min="0" step="0.5" value={f.act_hours} onChange={e => set('act_hours', e.target.value)} className={input} />
              </label>
              <label className="flex items-center gap-1.5 self-end pb-1.5 text-sm">
                <input id="rf-mc" type="checkbox" checked={f.mc_done} onChange={e => set('mc_done', e.target.checked)} /> Completed (takes it off the list)
              </label>
            </>
          )}
          <label className={`${label} col-span-2`}>Who does it
            <select id="rf-owner" value={f.owner} onChange={e => set('owner', e.target.value)} className={`${input} bg-white`}>
              <option value="">Automatic (8h or less on a route = route mechanic)</option>
              <option value="route" disabled={!f.route.trim()}>Route mechanic{routeName ? ` (${routeName})` : ''}</option>
              <option value="crew">Repair crew (to-schedule list)</option>
            </select>
          </label>
          <label className={`${label} col-span-2`}>Notes
            <textarea id="rf-notes" rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} className={input} />
          </label>
        </div>
        {!cur && <p className="text-xs text-stone-500">If you know the real repair number, enter it. When that repair shows up in an export, it merges with this one and keeps your booked days.</p>}
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="btn bg-stone-900 font-medium text-white hover:bg-stone-800 disabled:opacity-40">{busy ? 'Saving…' : cur ? 'Save changes' : 'Add repair'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  )
}
