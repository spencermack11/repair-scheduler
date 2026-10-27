import { useMemo, useState } from 'react'
import { ageOf, fmtHrs, fmtMoney, hoursLabel, isDone, isReady, ownerOf, round, scopeTip } from '../lib/calc'
import { endDrag, startDrag } from '../lib/drag'
import { useDerived } from '../derived'
import { useStore } from '../store'
import { Flags, HotButton, HoursBar, ReadyPill, RepDot } from './bits'
import type { RepairJob } from '../types'
import { normTown } from '../lib/importer'

// The list of repairs waiting to be put on the schedule. Drag a card onto a mechanic's day.

type Readiness = 'all' | 'ready' | 'notready'
type SortKey = 'newest' | 'age' | 'amount' | 'left' | 'idle' | 'route' | 'town'
type GroupKey = 'none' | 'route' | 'town' | 'rep'
export interface QueueFilter {
  q: string
  readiness: Readiness
  hotOnly: boolean
  route: string
  rep: string
  sort: SortKey
  group: GroupKey
  withBooked: boolean // include repairs with no hours left to schedule
  withHidden: boolean // include hidden repairs and ones missing from the latest export
}
const KEY = 'repair-scheduler-queue-v2'
const DEFAULT: QueueFilter = { q: '', readiness: 'all', hotOnly: false, route: '', rep: '', sort: 'newest', group: 'none', withBooked: false, withHidden: false }
function readFilter(): QueueFilter { try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULT } }

export function matchesSearch(r: RepairJob, q: string, routeName?: string | null) {
  if (!q) return true
  const hay = `${routeName ?? ''} ${r.repair_number} ${r.customer_number ?? ''} ${r.building} ${r.unit ?? ''} ${r.work_type} ${r.quote ?? ''} ${r.town ?? ''} ${r.town ? normTown(r.town) + ' ' + normTown(r.town).replace(/\bSAINT\b/gi, 'ST') : ''} ${r.sales_rep ?? ''} ${r.route ?? ''}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w))
}

export default function Queue({ onOpen, armed, onArm, onNew }: { onOpen: (id: string) => void; armed: string | null; onArm: (id: string | null) => void; onNew: () => void }) {
  const repairs = useStore(s => s.repairs)
  const { progress, todayStr, routeName, routeLabel } = useDerived()
  const [f, setF] = useState<QueueFilter>(readFilter)
  const [showFilters, setShowFilters] = useState(false)
  const upd = (patch: Partial<QueueFilter>) => setF(cur => {
    const next = { ...cur, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify({ ...next, q: '' })) } catch { /* storage off */ }
    return next
  })

  const routes = useMemo(() => [...new Set(repairs.map(r => r.route).filter((x): x is number => x !== null))].sort((a, b) => a - b), [repairs])
  const reps = useMemo(() => [...new Set(repairs.map(r => r.sales_rep).filter((x): x is string => !!x))].sort(), [repairs])

  const list = useMemo(() => {
    const out = repairs.filter(r => {
      const p = progress.get(r.id)!
      if (!f.withHidden && (r.hidden || !r.in_latest_import)) return false
      if (isDone(r)) return false // MC / SC / CC / AC complete: finished, nothing to schedule
      if (ownerOf(r) === 'route') return false // the route mechanic's; see the Route repairs tab
      if (!f.withBooked && p.fully) return false
      if (f.hotOnly && !r.priority) return false
      if (f.readiness !== 'all' && isReady(r) !== (f.readiness === 'ready')) return false
      if (f.route && String(r.route) !== f.route) return false
      if (f.rep && r.sales_rep !== f.rep) return false
      return matchesSearch(r, f.q, routeName(r.route))
    })
    const age = (r: RepairJob) => ageOf(r, todayStr) ?? -1
    const by: Record<SortKey, (a: RepairJob, b: RepairJob) => number> = {
      newest: (a, b) => (b.req_date ?? '').localeCompare(a.req_date ?? '') || b.repair_number.localeCompare(a.repair_number),
      age: (a, b) => age(b) - age(a),
      amount: (a, b) => b.amount - a.amount,
      left: (a, b) => progress.get(b.id)!.left - progress.get(a.id)!.left,
      idle: (a, b) => (b.days_inactive ?? -1) - (a.days_inactive ?? -1),
      route: (a, b) => routeLabel(a.route).localeCompare(routeLabel(b.route)) || age(b) - age(a),
      town: (a, b) => (a.town ?? '').localeCompare(b.town ?? '') || age(b) - age(a),
    }
    // hot repairs always float to the top
    return out.sort((a, b) => Number(b.priority) - Number(a.priority) || by[f.sort](a, b))
  }, [repairs, progress, f, todayStr, routeName])

  const groups = useMemo(() => {
    if (f.group === 'none') return [{ key: '', items: list }]
    const keyOf = (r: RepairJob) => (f.group === 'route' ? (r.route !== null ? `${routeLabel(r.route)}${routeName(r.route) ? ` (${r.route})` : ''}` : 'No route') : f.group === 'town' ? `${r.town ? normTown(r.town) : 'No town'}${r.state ? ', ' + r.state : ''}` : r.sales_rep ?? 'No rep')
    const m = new Map<string, RepairJob[]>()
    for (const r of list) { const k = keyOf(r); let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(r) }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([key, items]) => ({ key, items }))
  }, [list, f.group, routeLabel, routeName])

  const totLeft = list.reduce((s, r) => s + progress.get(r.id)!.left, 0)
  const totAmt = list.reduce((s, r) => s + r.amount, 0)
  const activeFilters = (f.route ? 1 : 0) + (f.rep ? 1 : 0) + (f.withBooked ? 1 : 0) + (f.withHidden ? 1 : 0)
  const hotCount = useMemo(() => repairs.filter(r => r.priority && !isDone(r) && ownerOf(r) === 'crew' && !r.hidden && r.in_latest_import && !progress.get(r.id)!.fully).length, [repairs, progress])
  const chip = (on: boolean) => `rounded-full border px-2 py-0.5 text-xs ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`

  return (
    <aside className="flex min-h-0 w-full flex-col border-r border-stone-300 bg-stone-50 md:w-[340px] md:shrink-0">
      <div className="space-y-2 border-b border-stone-300 bg-white p-2">
        <div className="flex items-center gap-2">
          <h2 className="shrink-0 whitespace-nowrap text-sm font-semibold" title="Crew repairs. Repairs of 8h or less on a route belong to the route mechanic (Route repairs tab).">To schedule</h2>
          <span className="min-w-0 truncate text-xs text-stone-500 tabular-nums">{list.length} · {fmtHrs(totLeft)} left · {fmtMoney(totAmt)}</span>
          <button className="btn ml-auto shrink-0 px-2 py-0.5 text-xs font-medium" onClick={onNew} title="Add a repair that isn't in the export">+ New repair</button>
        </div>
        <input value={f.q} onChange={e => upd({ q: e.target.value })} placeholder="Search building, town, unit, repair #…"
          className="w-full rounded border border-stone-300 px-2 py-1 text-sm" />
        <div className="flex flex-wrap items-center gap-1">
          {([['all', 'All'], ['ready', 'Ready'], ['notready', 'Not ready']] as const).map(([k, t]) => (
            <button key={k} aria-pressed={f.readiness === k} onClick={() => upd({ readiness: k })} className={chip(f.readiness === k)}
              title={k === 'ready' ? 'Parts in house' : k === 'notready' ? 'Waiting on parts' : undefined}>{t}</button>
          ))}
          <button aria-pressed={f.hotOnly} onClick={() => upd({ hotOnly: !f.hotOnly })} className={`${chip(f.hotOnly)} ml-auto`} title="Show only hot repairs">
            🔥 Hot{hotCount ? ` (${hotCount})` : ''}
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <label className="flex items-center gap-1">Sort
            <select value={f.sort} onChange={e => upd({ sort: e.target.value as SortKey })} className="rounded border border-stone-300 bg-white px-1 py-0.5">
              <option value="newest">Newest first</option>
              <option value="age">Oldest first</option>
              <option value="amount">Biggest $</option>
              <option value="left">Most hours left</option>
              <option value="idle">Longest idle</option>
              <option value="route">Route</option>
              <option value="town">Town</option>
            </select>
          </label>
          <label className="flex items-center gap-1">Group
            <select value={f.group} onChange={e => upd({ group: e.target.value as GroupKey })} className="rounded border border-stone-300 bg-white px-1 py-0.5">
              <option value="none">None</option>
              <option value="route">Route</option>
              <option value="town">Town</option>
              <option value="rep">Sales rep</option>
            </select>
          </label>
          <button className="ml-auto whitespace-nowrap rounded px-1.5 py-0.5 text-stone-700 underline-offset-2 hover:underline" aria-expanded={showFilters} onClick={() => setShowFilters(v => !v)}>
            More{activeFilters ? ` (${activeFilters})` : ''} {showFilters ? '▴' : '▾'}
          </button>
        </div>
        {showFilters && (
          <div className="space-y-1.5 rounded border border-stone-200 bg-stone-50 p-2 text-xs">
            <div className="flex gap-2">
              <select value={f.route} onChange={e => upd({ route: e.target.value })} className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1 py-0.5" aria-label="Route">
                <option value="">All route mechanics</option>
                {[...routes].sort((a, b) => routeLabel(a).localeCompare(routeLabel(b))).map(r => <option key={r} value={r}>{routeName(r) ? `${routeName(r)} (${r})` : `Route ${r}`}</option>)}
              </select>
              <select value={f.rep} onChange={e => upd({ rep: e.target.value })} className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1 py-0.5" aria-label="Sales rep">
                <option value="">All sales reps</option>
                {reps.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.withBooked} onChange={e => upd({ withBooked: e.target.checked })} /> Include fully booked repairs</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.withHidden} onChange={e => upd({ withHidden: e.target.checked })} /> Include hidden and not-in-export repairs</label>
            <button className="underline" onClick={() => upd({ ...DEFAULT })}>Reset filters</button>
          </div>
        )}
        {armed && (
          <div className="flex items-center gap-2 rounded bg-sky-100 px-2 py-1 text-xs text-sky-900">
            Tap a mechanic's day to place it.
            <button className="ml-auto underline" onClick={() => onArm(null)}>Cancel</button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!list.length && <p className="p-4 text-center text-sm text-stone-500">{!repairs.length ? 'No repairs yet. Use Import to load your repair export.' : f.hotOnly ? 'No hot repairs waiting. Mark one with 🔥 on its card.' : 'Nothing matches these filters.'}</p>}
        {groups.map(g => (
          <section key={g.key} className="mb-2">
            {g.key && (
              <h3 className="sticky top-0 z-10 -mx-2 mb-1 flex bg-stone-200/95 px-3 py-1 text-xs font-semibold">
                {g.key}<span className="ml-auto font-normal tabular-nums text-stone-600">{g.items.length} · {fmtHrs(g.items.reduce((s, r) => s + progress.get(r.id)!.left, 0))}</span>
              </h3>
            )}
            <ul className="space-y-1.5">
              {g.items.map(r => <QueueCard key={r.id} r={r} onOpen={onOpen} armed={armed === r.id} onArm={onArm} />)}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  )
}

function QueueCard({ r, onOpen, armed, onArm }: { r: RepairJob; onOpen: (id: string) => void; armed: boolean; onArm: (id: string | null) => void }) {
  const { progress, todayStr, routeLabel } = useDerived()
  const p = progress.get(r.id)!
  const age = ageOf(r, todayStr)
  return (
    <li draggable onDragStart={e => startDrag(e, { type: 'repair', id: r.id })} onDragEnd={endDrag}
      className={`group cursor-grab rounded border bg-white p-2 text-xs shadow-sm active:cursor-grabbing ${armed ? 'border-sky-500 ring-2 ring-sky-300' : r.priority ? 'border-orange-300 hover:border-orange-500' : 'border-stone-200 hover:border-stone-400'}`}>
      <div className="flex items-start gap-1.5">
        <span className="mt-1"><RepDot rep={r.sales_rep} /></span>
        <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(r.id)} title="Open the repair's details">
          <div className="truncate text-[13px] font-semibold leading-tight" title={r.building}>{r.building || r.repair_number}</div>
          <div className="truncate text-stone-600" title={scopeTip(r)}>{r.unit && <span className="font-mono text-[11px] text-stone-500">{r.unit} · </span>}{r.work_type || '—'}</div>
          <div className="truncate text-stone-500">{r.town}{r.state ? `, ${r.state}` : ''} · <span title={r.route !== null ? `Route ${r.route}` : undefined}>{routeLabel(r.route)}</span> · {r.sales_rep ?? 'No rep'}</div>
        </button>
        <HotButton job={r} className="mt-px text-[15px]" />
        <div className="shrink-0 text-right tabular-nums">
          <div className="text-[13px] font-semibold" title={p.noEstimate ? (r.amount === 0 ? 'Full maintenance: $0, no estimate' : 'Time & material: no hour estimate') : 'Hours left to book'}>{hoursLabel(r, p)}</div>
          <div className="text-stone-500">{fmtMoney(r.amount)}</div>
          <div className="text-stone-500" title="Days since requisition">{age === null ? '' : age < 0 ? 'future' : `${age}d`}</div>
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <ReadyPill job={r} />
        <HoursBar p={p} className="flex-1" />
        <span className="shrink-0 text-[11px] tabular-nums text-stone-500">{round(p.done + p.booked)}/{round(p.est)}h</span>
        <button className={`shrink-0 rounded border px-1.5 text-[11px] ${armed ? 'border-sky-600 bg-sky-600 text-white' : 'border-stone-300 hover:bg-stone-100'}`}
          onClick={() => onArm(armed ? null : r.id)} title="Pick this repair, then tap a mechanic's day (works on touch screens too)">{armed ? 'Picked' : 'Place'}</button>
      </div>
      <div className="mt-1 empty:hidden"><Flags job={r} p={p} max={4} /></div>
    </li>
  )
}
