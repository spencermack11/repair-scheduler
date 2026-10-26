import { useMemo, useState, type ReactNode } from 'react'
import { BILLING_LABEL, ageOf, billingOf, fmtMoney, isDone, isReady, ownerOf, round, scopeTip } from '../lib/calc'
import { md, mdy } from '../lib/dates'
import { downloadCSV } from '../lib/exporter'
import { useDerived } from '../derived'
import { inPreview, useStore } from '../store'
import { Flags, HotButton, ReadyPill, RepDot } from './bits'
import { matchesSearch } from './Queue'
import type { RepairJob } from '../types'

// Every repair in one sortable table, with the scheduling numbers next to the export's.

type Col = { key: string; label: string; num?: boolean; tip?: (r: RepairJob) => string; get: (r: RepairJob) => string | number | null; show?: (r: RepairJob) => ReactNode; title?: string }

export default function RepairsTable({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const repairs = useStore(s => s.repairs)
  const d = useDerived()
  const [q, setQ] = useState('')
  const [state, setState] = useState<'' | 'ready' | 'notready' | 'hot'>('')
  const [owner, setOwner] = useState<'' | 'route' | 'crew'>('')
  const [billing, setBilling] = useState<'' | 'fm' | 'tm' | 'quoted'>('')
  const [scope, setScope] = useState<'open' | 'all' | 'unbooked' | 'gone' | 'done'>('open')
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'req', dir: -1 })

  const nextVisit = (r: RepairJob) => (d.byRepair.get(r.id) ?? []).find(v => v.day >= d.todayStr)?.day ?? null
  const cols: Col[] = useMemo(() => [
    { key: 'num', label: 'Repair #', get: r => r.repair_number, show: r => <span className="font-mono text-xs">{r.repair_number}</span> },
    { key: 'hot', label: '🔥', get: r => (r.priority ? 1 : 0), show: r => <HotButton job={r} />, title: 'Hot' },
    { key: 'ready', label: 'Ready', get: r => (isReady(r) ? 'Ready' : 'Not ready'), show: r => <ReadyPill job={r} />, title: 'Parts in house (click a pill to change)' },
    { key: 'owner', label: 'Owner', get: r => (ownerOf(r) === 'route' ? `Route: ${d.routeLabel(r.route)}` : 'Crew'), title: 'Route mechanic (8h or less on a route) or the repair crews' },
    { key: 'building', label: 'Building', get: r => r.building, show: r => <span className="font-medium">{r.building}</span> },
    { key: 'unit', label: 'Unit', get: r => r.unit, show: r => <span className="font-mono text-xs">{r.unit}</span> },
    { key: 'work', label: 'Work type', get: r => r.work_type, tip: scopeTip },
    { key: 'town', label: 'Town', get: r => `${r.town ?? ''}${r.state ? ', ' + r.state : ''}` },
    { key: 'route', label: 'Route', get: r => d.routeLabel(r.route), show: r => (r.route === null ? '' : <span className="whitespace-nowrap">{d.routeLabel(r.route)}{d.routeName(r.route) && <span className="ml-1 text-xs text-stone-500">{r.route}</span>}</span>) },
    { key: 'rep', label: 'Sales rep', get: r => r.sales_rep, show: r => <span className="flex items-center gap-1.5 whitespace-nowrap"><RepDot rep={r.sales_rep} size={8} />{r.sales_rep}</span> },
    { key: 'req', label: 'Req date', get: r => r.req_date, show: r => (r.req_date ? mdy(r.req_date) : '') },
    { key: 'age', label: 'Age', num: true, get: r => ageOf(r, d.todayStr), title: 'Days since the requisition date' },
    { key: 'amount', label: 'Amount', num: true, get: r => r.amount, show: r => fmtMoney(r.amount) },
    { key: 'est', label: 'Est', num: true, get: r => r.est_hours, show: r => (billingOf(r) === 'quoted' ? r.est_hours : <span className="text-xs text-stone-500">{billingOf(r) === 'fm' ? 'FM' : 'T&M'}</span>), title: 'Estimated install hours (FM = full maintenance, T&M = time & material)' },
    { key: 'billing', label: 'Type', get: r => BILLING_LABEL[billingOf(r)], title: '$0 = full maintenance; 0 hours with a $ amount = time & material' },
    { key: 'act', label: 'Act', num: true, get: r => r.act_hours, title: 'Actual install hours (from the export)' },
    { key: 'booked', label: 'Booked', num: true, get: r => round(d.progress.get(r.id)!.booked), title: 'Hours on the schedule from today on' },
    { key: 'left', label: 'Left', num: true, get: r => round(d.progress.get(r.id)!.left), title: 'Hours still to schedule' },
    { key: 'next', label: 'Next day', get: nextVisit, show: r => { const n = nextVisit(r); return n ? md(n) : '' } },
    { key: 'idle', label: 'Idle', num: true, get: r => r.days_inactive, title: 'Days of inactivity (from the export)' },
  ], [d])

  const rows = useMemo(() => {
    const out = repairs.filter(r => {
      if (scope === 'open' && (isDone(r) || !r.in_latest_import)) return false
      if (scope === 'unbooked' && (isDone(r) || !r.in_latest_import || d.progress.get(r.id)!.fully)) return false
      if (scope === 'gone' && r.in_latest_import) return false
      if (scope === 'done' && !isDone(r)) return false
      if (state === 'hot' && !r.priority) return false
      if (owner && ownerOf(r) !== owner) return false
      if (billing && billingOf(r) !== billing) return false
      if ((state === 'ready' || state === 'notready') && isReady(r) !== (state === 'ready')) return false
      return matchesSearch(r, q, d.routeName(r.route))
    })
    const col = cols.find(c => c.key === sort.key) ?? cols[0]
    return out.sort((a, b) => {
      const x = col.get(a)
      const y = col.get(b)
      if (x === null || x === '') return 1
      if (y === null || y === '') return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir
    })
  }, [repairs, scope, state, q, sort, cols, d])

  const tot = rows.reduce((t, r) => { const p = d.progress.get(r.id)!; return { amt: t.amt + r.amount, est: t.est + r.est_hours, act: t.act + r.act_hours, booked: t.booked + p.booked, left: t.left + p.left } }, { amt: 0, est: 0, act: 0, booked: 0, left: 0 })

  const exportRows = () => downloadCSV('repairs', [...cols.map(c => (c.key === 'hot' ? 'Hot' : c.label)), 'Notes'],
    rows.map(r => [...cols.map(c => (c.key === 'hot' ? (r.priority ? 'Hot' : '') : c.get(r))), r.notes ?? '']))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-300 bg-white px-3 py-2 text-sm">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" className="w-56 rounded border border-stone-300 px-2 py-1" />
        <select value={scope} onChange={e => setScope(e.target.value as typeof scope)} className="rounded border border-stone-300 bg-white px-1.5 py-1">
          <option value="open">Open (not completed)</option>
          <option value="unbooked">Open with hours left to book</option>
          <option value="all">Everything</option>
          <option value="gone">Not in latest export</option>
          <option value="done">Completed (MC/SC done)</option>
        </select>
        <select value={state} onChange={e => setState(e.target.value as typeof state)} className="rounded border border-stone-300 bg-white px-1.5 py-1">
          <option value="">Ready and not ready</option>
          <option value="ready">Ready only</option>
          <option value="notready">Not ready only</option>
          <option value="hot">🔥 Hot only</option>
        </select>
        <select value={owner} onChange={e => setOwner(e.target.value as typeof owner)} className="rounded border border-stone-300 bg-white px-1.5 py-1" aria-label="Owner">
          <option value="">Route and crew</option>
          <option value="route">Route repairs</option>
          <option value="crew">Crew repairs</option>
        </select>
        <select value={billing} onChange={e => setBilling(e.target.value as typeof billing)} className="rounded border border-stone-300 bg-white px-1.5 py-1" aria-label="Type">
          <option value="">Any type</option>
          <option value="quoted">Booked</option>
          <option value="tm">Time & material</option>
          <option value="fm">Full maintenance</option>
        </select>
        <span className="text-stone-600 tabular-nums">{rows.length} repairs · {fmtMoney(tot.amt)} · est {round(tot.est)}h · left {round(tot.left)}h</span>
        <button className="btn ml-auto font-medium" onClick={onNew}>+ New repair</button>
        {!inPreview && <button className="btn" onClick={exportRows}>Download CSV</button>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-white">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-stone-200">
            <tr>
              {cols.map(c => (
                <th key={c.key} title={c.title} className={`whitespace-nowrap border-b border-stone-300 px-2 py-1.5 font-medium ${c.num ? 'text-right' : 'text-left'}`}>
                  <button onClick={() => setSort(s => ({ key: c.key, dir: s.key === c.key ? (-s.dir as 1 | -1) : c.num ? -1 : 1 }))} className="hover:underline">
                    {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                  </button>
                </th>
              ))}
              <th className="border-b border-stone-300 px-2 py-1.5 text-left font-medium">Flags</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} onClick={() => onOpen(r.id)} className={`cursor-pointer border-b border-stone-100 hover:bg-sky-50 ${r.hidden || !r.in_latest_import ? 'text-stone-400' : ''}`}>
                {cols.map(c => (
                  <td key={c.key} title={c.tip ? c.tip(r) : !c.num && typeof c.get(r) === 'string' ? String(c.get(r)) : undefined} className={`max-w-[260px] truncate px-2 py-1 ${c.num ? 'text-right tabular-nums' : ''}`}>{c.show ? c.show(r) : c.get(r)}</td>
                ))}
                <td className="px-2 py-1"><Flags job={r} p={d.progress.get(r.id)!} max={3} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-8 text-center text-sm text-stone-500">No repairs match.</p>}
      </div>
    </div>
  )
}
