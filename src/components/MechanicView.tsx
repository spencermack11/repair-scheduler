import { useMemo } from 'react'
import { ageOf, billingOf, isDone, isReady, ownerOf, scopeCut } from '../lib/calc'
import { mdy, monD } from '../lib/dates'
import { useDerived } from '../derived'
import { useStore } from '../store'
import type { RepairJob } from '../types'

// The page a route mechanic gets: their open route repairs, read only, sized for a phone.
// Opened from a link like  https://<site>/?route=305 . It stays current: changes show up while it's open.

export const routeLink = (route: number) => `${location.origin}${location.pathname}?route=${route}`

export default function MechanicView({ route }: { route: number }) {
  const repairs = useStore(s => s.repairs)
  const d = useDerived()
  const name = d.routeName(route)

  const list = useMemo(() => repairs
    .filter(r => r.route === route && !isDone(r) && !r.hidden && r.in_latest_import && ownerOf(r) === 'route')
    .sort((a, b) => Number(b.priority) - Number(a.priority) || Number(isReady(b)) - Number(isReady(a)) || (a.req_date ?? '').localeCompare(b.req_date ?? '')),
  [repairs, route])
  const hours = list.reduce((s, r) => s + r.est_hours, 0)
  const notReady = list.filter(r => !isReady(r)).length

  return (
    <div className="min-h-full bg-stone-100 text-stone-900">
      <header className="sticky top-0 z-10 border-b border-stone-300 bg-white px-4 pb-3 pt-4">
        <div className="mx-auto max-w-xl">
          <div className="text-xs uppercase tracking-wide text-stone-500">Route {route} · open repairs</div>
          <h1 className="text-xl font-semibold leading-tight">{name ?? `Route ${route}`}</h1>
          <p className="mt-0.5 text-sm text-stone-600">
            {list.length} repair{list.length === 1 ? '' : 's'} · {Math.round(hours * 10) / 10}h estimated
            {notReady ? ` · ${notReady} waiting on parts` : ''}
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-3 px-3 py-3">
        {!list.length && <p className="rounded-lg bg-white p-6 text-center text-stone-600">No open repairs on this route right now.</p>}
        {list.map(r => <RepairCard key={r.id} r={r} />)}
        <p className="pb-6 pt-2 text-center text-xs text-stone-500">This list updates on its own. Updated {new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.</p>
      </main>
    </div>
  )
}

function RepairCard({ r }: { r: RepairJob }) {
  const d = useDerived()
  const ready = isReady(r)
  const billing = billingOf(r)
  const age = ageOf(r, d.todayStr)
  const cut = scopeCut(r)
  const next = (d.byRepair.get(r.id) ?? []).find(v => v.day >= d.todayStr)
  const where = [r.building, r.town, r.state].filter(Boolean).join(', ')
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`
  return (
    <article className={`rounded-lg border bg-white p-3 shadow-sm ${r.priority ? 'border-orange-300' : 'border-stone-200'}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{r.priority && '🔥 '}{r.building}</h2>
          <a href={maps} target="_blank" rel="noreferrer" className="text-sm text-sky-700 underline underline-offset-2">{r.town}{r.state ? `, ${r.state}` : ''}</a>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-base font-semibold tabular-nums">{r.est_hours > 0 ? `${r.est_hours}h` : billing === 'tm' ? 'T&M' : '—'}</div>
          <div className="text-xs text-stone-500">{billing === 'fm' ? 'Full maint.' : billing === 'tm' ? 'Time & material' : 'Booked'}</div>
        </div>
      </div>

      <p className="mt-2 text-sm [overflow-wrap:anywhere]">
        {r.unit && <span className="font-mono text-stone-500">{r.unit} · </span>}
        {r.work_type || 'No work type'}{cut === 'work' && '…'}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
        <span className={`rounded-full px-2 py-0.5 font-medium ring-1 ${ready ? 'bg-emerald-50 text-emerald-800 ring-emerald-300' : 'bg-amber-50 text-amber-900 ring-amber-300'}`}>
          {ready ? 'Ready: parts in house' : 'Not ready: waiting on parts'}
        </span>
        {next && <span className="font-medium text-sky-800">Scheduled {monD(next.day)}</span>}
        <span>Repair #{r.repair_number}</span>
        {r.quote && <span>Quote {r.quote}{cut === 'quote' && '…'}</span>}
        {r.req_date && <span>Requested {mdy(r.req_date)}{age !== null && age >= 0 ? ` (${age}d)` : ''}</span>}
      </div>

      {r.notes && <p className="mt-2 whitespace-pre-wrap rounded bg-stone-50 px-2 py-1.5 text-sm text-stone-700">{r.notes}</p>}
      {cut === 'work' && <p className="mt-1 text-[11px] text-stone-500">Description is cut off in the export. Check the full scope in the system.</p>}
    </article>
  )
}
