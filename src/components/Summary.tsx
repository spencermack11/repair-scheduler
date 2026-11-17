import { useMemo } from 'react'
import { BILLING_LABEL, ageOf, billingOf, fmtHrs, fmtMoney, isDone, isReady, ownerOf, round, visitValue, type Billing } from '../lib/calc'
import { addDays, monD } from '../lib/dates'
import { useDerived } from '../derived'
import { useStore } from '../store'
import { RepDot, Stat } from './bits'
import type { RepairJob } from '../types'

// The numbers: how full the coming weeks are, and where the backlog sits (by route, sales rep and status).

const WEEKS = 8

export default function Summary({ onGoToWeek }: { onGoToWeek: (monday: string) => void }) {
  const repairs = useStore(s => s.repairs)
  const visits = useStore(s => s.visits)
  const people = useStore(s => s.people)
  const { dayHours, workDays } = useStore(s => s.settings)
  const d = useDerived()
  const workdays = workDays

  const weeks = useMemo(() => Array.from({ length: WEEKS }, (_, i) => {
    const mon = addDays(d.thisMonday, 7 * i)
    const end = addDays(mon, 6)
    const onRepair = people.filter(p => d.crewWeek(p.id, mon)?.kind === 'repair')
    const repairPeople = onRepair.length
    // single vacation days come off the capacity
    const daysOff = onRepair.reduce((n, p) => n + Array.from({ length: workdays }, (_, k) => addDays(mon, k)).filter(day => d.isOff(p.id, day)).length, 0)
    const vs = visits.filter(v => v.day >= mon && v.day <= end)
    const booked = round(vs.reduce((s, v) => s + v.hours, 0))
    const value = vs.reduce((s, v) => s + visitValue(d.repairById.get(v.repair_id), v.hours), 0)
    const cap = (repairPeople * workdays - daysOff) * dayHours
    return { mon, repairPeople, cap, booked, value, jobs: new Set(vs.map(v => v.repair_id)).size, mechanics: new Set(vs.map(v => v.person_id)).size }
  }), [d, people, visits, dayHours, workdays])

  const open = useMemo(() => repairs.filter(r => !isDone(r) && r.in_latest_import && !r.hidden), [repairs])
  const totals = useMemo(() => open.reduce((t, r) => {
    const p = d.progress.get(r.id)!
    return { n: t.n + 1, amt: t.amt + r.amount, left: t.left + p.left, booked: t.booked + p.booked, route: t.route + (ownerOf(r) === 'route' ? 1 : 0) }
  }, { n: 0, amt: 0, left: 0, booked: 0, route: 0 }), [open, d])
  const byBilling = useMemo(() => {
    const out: Record<Billing, { n: number; amt: number; hrs: number }> = { quoted: { n: 0, amt: 0, hrs: 0 }, tm: { n: 0, amt: 0, hrs: 0 }, fm: { n: 0, amt: 0, hrs: 0 } }
    for (const r of open) { const b = out[billingOf(r)]; b.n++; b.amt += r.amount; b.hrs += r.est_hours }
    return out
  }, [open])
  // Backlog weeks count crew repairs only: route repairs are done by the route mechanics, not the repair crews.
  const ready = open.filter(r => isReady(r) && ownerOf(r) === 'crew')
  const readyLeft = ready.reduce((s, r) => s + d.progress.get(r.id)!.left, 0)
  const avgCap = weeks.slice(0, 4).reduce((s, w) => s + w.cap, 0) / 4

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="grid grid-cols-2 gap-4 rounded-lg border border-stone-300 bg-white p-4 sm:grid-cols-5">
          <Stat label="Open repairs" value={String(totals.n)} sub={`${totals.n - totals.route} crew · ${totals.route} route`} />
          <Stat label="Open value" value={fmtMoney(totals.amt)} />
          <Stat label="Hours left to book" value={fmtHrs(totals.left)} sub={`${fmtHrs(readyLeft)} crew, Ready (parts in house)`} />
          <Stat label="Booked from today" value={fmtHrs(totals.booked)} />
          <Stat label="Backlog in weeks" value={avgCap ? String(round(readyLeft / avgCap)) : '—'} sub="Ready crew hours ÷ avg Repair-week capacity (next 4 wks)" />
        </div>

        <section className="rounded-lg border border-stone-300 bg-white">
          <h2 className="border-b border-stone-200 px-4 py-2 text-sm font-semibold">Open repairs by type</h2>
          <div className="grid grid-cols-1 divide-y divide-stone-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {(['quoted', 'tm', 'fm'] as const).map(k => (
              <div key={k} className="px-4 py-3">
                <div className="text-[11px] uppercase tracking-wide text-stone-500">{BILLING_LABEL[k]}</div>
                <div className="text-2xl font-semibold tabular-nums">{byBilling[k].n}</div>
                <div className="text-xs text-stone-500 tabular-nums">
                  {k === 'fm' ? `$0 repairs · ${fmtHrs(byBilling[k].hrs)} estimated` : k === 'tm' ? `0h estimate · ${fmtMoney(byBilling[k].amt)}` : `${fmtHrs(byBilling[k].hrs)} · ${fmtMoney(byBilling[k].amt)}`}
                </div>
              </div>
            ))}
          </div>
          <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">Full maintenance = $0 on the repair. Time &amp; material = a $ amount but no hour estimate.</p>
        </section>

        <section className="rounded-lg border border-stone-300 bg-white">
          <h2 className="border-b border-stone-200 px-4 py-2 text-sm font-semibold">Next {WEEKS} weeks</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="px-4 py-1.5 font-medium">Week of</th>
                  <th className="px-2 py-1.5 text-right font-medium" title="People on a Repair week on the crew grid">Repair-week people</th>
                  <th className="px-2 py-1.5 text-right font-medium">Capacity</th>
                  <th className="px-2 py-1.5 text-right font-medium">Booked</th>
                  <th className="w-1/4 px-2 py-1.5 font-medium">Full</th>
                  <th className="px-2 py-1.5 text-right font-medium" title="Dollar amount pro-rated by booked hours">Value</th>
                  <th className="px-2 py-1.5 text-right font-medium">Repairs</th>
                  <th className="px-4 py-1.5 text-right font-medium">Mechanics</th>
                </tr>
              </thead>
              <tbody>
                {weeks.map(w => {
                  const pct = w.cap ? Math.round((w.booked / w.cap) * 100) : w.booked ? 100 : 0
                  return (
                    <tr key={w.mon} className="border-t border-stone-100 tabular-nums">
                      <td className="px-4 py-1.5"><button className="font-medium underline-offset-2 hover:underline" onClick={() => onGoToWeek(w.mon)}>{monD(w.mon)}</button>{w.mon === d.thisMonday && <span className="ml-1.5 text-xs text-sky-700">this week</span>}</td>
                      <td className="px-2 py-1.5 text-right">{w.repairPeople}</td>
                      <td className="px-2 py-1.5 text-right">{fmtHrs(w.cap)}</td>
                      <td className="px-2 py-1.5 text-right">{fmtHrs(w.booked)}</td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${pct > 100 ? 'bg-red-500' : pct >= 85 ? 'bg-emerald-500' : 'bg-sky-500'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                          <span className="w-10 text-right text-xs">{w.cap ? `${pct}%` : '—'}</span>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right">{fmtMoney(w.value)}</td>
                      <td className="px-2 py-1.5 text-right">{w.jobs}</td>
                      <td className="px-4 py-1.5 text-right">{w.mechanics}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">Capacity counts people marked Repair on the crew grid × {workdays} days × {dayHours}h, less vacation days. Booked counts everyone, including people booked on other weeks.</p>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Breakdown title="Full maintenance by route" rows={open.filter(r => billingOf(r) === 'fm')} keyOf={r => (r.route !== null && d.routeName(r.route) ? `${d.routeName(r.route)} (${r.route})` : d.routeLabel(r.route))} />
          <Breakdown title="Route vs crew" rows={open} order="given" keys={['Route repairs', 'Crew repairs']} keyOf={r => (ownerOf(r) === 'route' ? 'Route repairs' : 'Crew repairs')} />
          <Breakdown title="Backlog by route" rows={open} keyOf={r => (r.route !== null && d.routeName(r.route) ? `${d.routeName(r.route)} (${r.route})` : d.routeLabel(r.route))} />
          <Breakdown title="Backlog by sales rep" rows={open} keyOf={r => r.sales_rep ?? 'No rep'} dot />
          <Breakdown title="Backlog by parts status" rows={open} keyOf={r => (r.priority ? (isReady(r) ? '🔥 Hot · Ready' : '🔥 Hot · Not ready') : isReady(r) ? 'Ready' : 'Not ready')} order="given" keys={['🔥 Hot · Ready', '🔥 Hot · Not ready', 'Ready', 'Not ready']} />
          <Breakdown title="Backlog by age" rows={open} order="given" keyOf={r => {
            const a = ageOf(r, d.todayStr)
            return a === null ? 'No date' : a < 30 ? '0–29 days' : a < 60 ? '30–59 days' : a < 120 ? '60–119 days' : a < 180 ? '120–179 days' : '180+ days'
          }} keys={['0–29 days', '30–59 days', '60–119 days', '120–179 days', '180+ days', 'No date']} />
        </div>
      </div>
    </div>
  )
}

function Breakdown({ title, rows, keyOf, dot, keys, order }: { title: string; rows: RepairJob[]; keyOf: (r: RepairJob) => string; dot?: boolean; keys?: string[]; order?: 'given' }) {
  const d = useDerived()
  const groups = useMemo(() => {
    const m = new Map<string, { n: number; amt: number; left: number; booked: number; oldest: number }>()
    for (const k of keys ?? []) m.set(k, { n: 0, amt: 0, left: 0, booked: 0, oldest: 0 })
    for (const r of rows) {
      const k = keyOf(r)
      const g = m.get(k) ?? { n: 0, amt: 0, left: 0, booked: 0, oldest: 0 }
      const p = d.progress.get(r.id)!
      g.n++; g.amt += r.amount; g.left += p.left; g.booked += p.booked; g.oldest = Math.max(g.oldest, ageOf(r, d.todayStr) ?? 0)
      m.set(k, g)
    }
    const list = [...m.entries()].map(([key, g]) => ({ key, ...g }))
    return order === 'given' ? list : list.sort((a, b) => b.left - a.left || a.key.localeCompare(b.key, undefined, { numeric: true }))
  }, [rows, keyOf, keys, order, d])
  const max = Math.max(1, ...groups.map(g => g.left))
  return (
    <section className="rounded-lg border border-stone-300 bg-white">
      <h2 className="border-b border-stone-200 px-4 py-2 text-sm font-semibold">{title}</h2>
      <div className="max-h-[420px] overflow-y-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 bg-white text-left text-xs text-stone-500">
            <tr>
              <th className="px-4 py-1.5 font-medium" />
              <th className="px-2 py-1.5 text-right font-medium">Repairs</th>
              <th className="w-1/3 px-2 py-1.5 font-medium">Hours left</th>
              <th className="px-2 py-1.5 text-right font-medium">Booked</th>
              <th className="px-2 py-1.5 text-right font-medium">Value</th>
              <th className="px-4 py-1.5 text-right font-medium">Oldest</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(g => (
              <tr key={g.key} className="border-t border-stone-100">
                <td className="whitespace-nowrap px-4 py-1"><span className="flex items-center gap-1.5">{dot && <RepDot rep={g.key} size={8} />}{g.key}</span></td>
                <td className="px-2 py-1 text-right">{g.n}</td>
                <td className="px-2 py-1">
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100"><div className="h-full bg-stone-600" style={{ width: `${(g.left / max) * 100}%` }} /></div>
                    <span className="w-12 text-right text-xs">{fmtHrs(g.left)}</span>
                  </div>
                </td>
                <td className="px-2 py-1 text-right text-sky-700">{fmtHrs(g.booked)}</td>
                <td className="px-2 py-1 text-right">{fmtMoney(g.amt)}</td>
                <td className="px-4 py-1 text-right text-stone-600">{g.n ? `${g.oldest}d` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
