import { useMemo, useState } from 'react'
import { ROUTE_MAX_HOURS, scopeTip, ageOf, billingOf, fmtMoney, isDone, isReady, ownerOf } from '../lib/calc'
import { mdy } from '../lib/dates'
import { useDerived } from '../derived'
import { inPreview, notify, updateRepair, useStore } from '../store'
import { routeLink } from './MechanicView'
import { HotButton, ReadyPill } from './bits'
import { matchesSearch } from './Queue'
import type { RepairJob } from '../types'

// Route repairs: small repairs (8h or less) owned by each route's mechanic, one clean list per route.
// They stay off the crew to-schedule list unless a scheduler moves one over.

export default function RouteRepairs({ onOpen }: { onOpen: (id: string) => void }) {
  const repairs = useStore(s => s.repairs)
  const d = useDerived()
  const [q, setQ] = useState('')
  const [route, setRoute] = useState('')
  const [readiness, setReadiness] = useState<'all' | 'ready' | 'notready'>('all')
  const [hotOnly, setHotOnly] = useState(false)
  const [moved, setMoved] = useState<string[]>([]) // just-moved repairs, shown with an undo until the page changes

  const mine = useMemo(() => repairs.filter(r => !isDone(r) && !r.hidden && r.in_latest_import && ownerOf(r) === 'route'), [repairs])
  const shown = useMemo(() => mine.filter(r =>
    (!route || String(r.route) === route) &&
    (!hotOnly || r.priority) &&
    (readiness === 'all' || isReady(r) === (readiness === 'ready')) &&
    matchesSearch(r, q, d.routeName(r.route)),
  ), [mine, route, hotOnly, readiness, q, d])

  const groups = useMemo(() => {
    const m = new Map<number, RepairJob[]>()
    for (const r of shown) { let a = m.get(r.route!); if (!a) m.set(r.route!, (a = [])); a.push(r) }
    for (const list of m.values()) list.sort((a, b) => Number(b.priority) - Number(a.priority) || (b.req_date ?? '').localeCompare(a.req_date ?? ''))
    return [...m.entries()].map(([num, items]) => ({ num, name: d.routeLabel(num), items })).sort((a, b) => a.name.localeCompare(b.name))
  }, [shown, d])
  const routesWithWork = useMemo(() => [...new Set(mine.map(r => r.route!))].sort((a, b) => d.routeLabel(a).localeCompare(d.routeLabel(b))), [mine, d])

  const total = shown.reduce((t, r) => ({ hrs: t.hrs + r.est_hours, amt: t.amt + r.amount }), { hrs: 0, amt: 0 })
  const chip = (on: boolean) => `rounded-full border px-2 py-0.5 text-xs ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`
  const moveToCrew = (r: RepairJob) => { void updateRepair(r.id, { owner: 'crew' }); setMoved(m => [r.id, ...m]) }
  const undoMove = (id: string) => { void updateRepair(id, { owner: null }); setMoved(m => m.filter(x => x !== id)) }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-300 bg-white px-3 py-2 text-sm">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" className="w-48 rounded border border-stone-300 px-2 py-1" />
        <select value={route} onChange={e => setRoute(e.target.value)} className="rounded border border-stone-300 bg-white px-1.5 py-1" aria-label="Route">
          <option value="">All routes ({routesWithWork.length})</option>
          {routesWithWork.map(n => <option key={n} value={n}>{d.routeName(n) ? `${d.routeName(n)} (${n})` : `Route ${n}`}</option>)}
        </select>
        <div className="flex items-center gap-1">
          {([['all', 'All'], ['ready', 'Ready'], ['notready', 'Not ready']] as const).map(([k, t]) => (
            <button key={k} aria-pressed={readiness === k} onClick={() => setReadiness(k)} className={chip(readiness === k)}>{t}</button>
          ))}
          <button aria-pressed={hotOnly} onClick={() => setHotOnly(v => !v)} className={chip(hotOnly)}>🔥 Hot</button>
        </div>
        <span className="text-stone-600 tabular-nums">{shown.length} repairs · {Math.round(total.hrs * 10) / 10}h est · {fmtMoney(total.amt)}</span>
        <span className="ml-auto text-xs text-stone-500">{ROUTE_MAX_HOURS}h or less on a route goes to that route's mechanic. Moving one sends it to the crew to-schedule list.</span>
      </div>

      {!!moved.length && (
        <div className="flex flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-1.5 text-sm">
          Moved to the crew to-schedule list: {moved.map(id => d.repairById.get(id)?.building).filter(Boolean).slice(0, 3).join(', ')}{moved.length > 3 ? ` and ${moved.length - 3} more` : ''}.
          <button className="btn py-0.5 text-xs" onClick={() => undoMove(moved[0])}>Undo last</button>
          <button className="text-xs underline" onClick={() => setMoved([])}>Dismiss</button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {!groups.length && <p className="p-8 text-center text-sm text-stone-500">{mine.length ? 'Nothing matches these filters.' : 'No route repairs right now.'}</p>}
        <div className="mx-auto grid max-w-7xl items-start gap-4 xl:grid-cols-2">
          {groups.map(g => (
            <section key={g.num} className="min-w-0 rounded-lg border border-stone-300 bg-white">
              <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-stone-200 px-3 py-2">
                <span className="font-semibold">{g.name}</span>
                {d.routeName(g.num) && <span className="text-xs text-stone-500">route {g.num}</span>}
                <SendButton route={g.num} name={d.routeName(g.num)} count={g.items.length} />
                <span className="ml-auto text-xs tabular-nums text-stone-600">
                  {g.items.length} · {Math.round(g.items.reduce((s, r) => s + r.est_hours, 0) * 10) / 10}h
                  {g.items.some(r => r.priority) && ` · ${g.items.filter(r => r.priority).length} 🔥`}
                </span>
              </h2>
              <ul className="divide-y divide-stone-100">
                {g.items.map(r => {
                  const age = ageOf(r, d.todayStr)
                  const billing = billingOf(r)
                  return (
                    <li key={r.id} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-stone-50">
                      <HotButton job={r} className="text-base" />
                      <div className="min-w-0 flex-1">
                      <button className="block w-full min-w-0 text-left" onClick={() => onOpen(r.id)} title="Open the repair's details">
                        <div className="truncate font-medium" title={r.building}>{r.building}</div>
                        <div className="truncate text-xs text-stone-500" title={`${scopeTip(r)}\n${r.town ?? ''}`}>{r.unit && <span className="font-mono">{r.unit} · </span>}{r.work_type || '—'} · {r.town}</div>
                      </button>
                      <span className="mt-0.5 flex sm:hidden"><ReadyPill job={r} /></span>
                      </div>
                      <span className="hidden sm:inline-flex"><ReadyPill job={r} /></span>
                      <div className="w-16 shrink-0 text-right text-xs tabular-nums">
                        <div className="font-semibold" title={r.est_hours > 0 ? 'Estimated hours' : billing === 'tm' ? 'Time & material: no hour estimate' : 'No hour estimate'}>{r.est_hours > 0 ? `${r.est_hours}h` : billing === 'tm' ? 'T&M' : '—'}</div>
                        <div className="text-stone-500" title={billing === 'fm' ? 'Full maintenance ($0)' : undefined}>{billing === 'fm' ? 'Full maint.' : fmtMoney(r.amount)}</div>
                      </div>
                      <div className="hidden w-16 shrink-0 text-right text-xs text-stone-500 tabular-nums sm:block" title={r.req_date ? `Booked ${mdy(r.req_date)}` : undefined}>{age === null ? '' : age < 0 ? 'future' : `${age}d`}</div>
                      <button className="btn shrink-0 px-2 py-0.5 text-xs" onClick={() => moveToCrew(r)} title="Take it off the route mechanic and put it on the crew to-schedule list"><span className="hidden sm:inline">To crew →</span><span className="sm:hidden">→ Crew</span></button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

// Send a route mechanic the link to their read-only list. On a phone this opens the share menu (Messages, email,
// Teams…); on a computer it copies the link so you can paste it anywhere.
function SendButton({ route, name, count }: { route: number; name: string | null; count: number }) {
  const url = routeLink(route)
  const text = `${name ? name.split(' ')[0] + ', here' : 'Here'} ${count === 1 ? 'is your open repair' : `are your ${count} open repairs`} (route ${route}). This list stays up to date:`
  const send = async () => {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> }
    if (nav.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
      try { await nav.share({ title: `Route ${route} repairs`, text, url }); return } catch { /* closed the share menu */ return }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); notify(`Copied ${name ?? `route ${route}`}'s link and message. Paste it into a text or email.`) }
    catch { window.prompt('Copy this link:', url) }
  }
  return (
    <span className="flex items-center gap-1">
      <button className="btn px-2 py-0.5 text-xs font-medium" onClick={() => void send()} title="Send this mechanic a link to their open repairs (read only, always current)">Send list</button>
      {!inPreview && <a className="px-1 text-xs text-sky-700 underline underline-offset-2" href={url} target="_blank" rel="noreferrer" title="See what the mechanic sees">Preview</a>}
    </span>
  )
}
