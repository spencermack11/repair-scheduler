import { useMemo, useState } from 'react'
import { cellHours, cellKey, round } from '../lib/calc'
import { dayName, md, monDY, weekLabel } from '../lib/dates'
import { downloadCSV } from '../lib/exporter'
import { weekColumns } from '../lib/plan'
import { useDerived } from '../derived'
import { inPreview, useStore } from '../store'

// Paper for the week: an overview of everyone, and one sheet per mechanic with the details they need on site.

export default function PrintWeek({ monday, onClose }: { monday: string; onClose: () => void }) {
  const people = useStore(s => s.people)
  const groups = useStore(s => s.groups)
  const { workDays } = useStore(s => s.settings)
  const visits = useStore(s => s.visits)
  const d = useDerived()
  const [what, setWhat] = useState<'both' | 'overview' | 'sheets'>('both')
  const days = weekColumns(monday, workDays, day => visits.some(v => v.day === day)).map(c => c.day)

  const order = useMemo(() => {
    const gs = new Map(groups.map(g => [g.id, g.sort]))
    return [...people].sort((a, b) => (gs.get(a.group_id) ?? 999) - (gs.get(b.group_id) ?? 999) || a.sort - b.sort)
  }, [people, groups])
  const booked = order.filter(p => days.some(day => d.byCell.get(cellKey(p.id, day))?.length))

  const exportWeek = () => downloadCSV(`repair-week-${monday}`, ['Day', 'Mechanic', 'Hours', 'Repair #', 'Building', 'Unit', 'Work type', 'Town', 'Route', 'Route mechanic', 'Sales rep', 'Quote', 'Day note', 'Repair notes'],
    days.flatMap(day => booked.flatMap(p => (d.byCell.get(cellKey(p.id, day)) ?? []).map(v => {
      const r = d.repairById.get(v.repair_id)
      return [day, p.name, v.hours, r?.repair_number, r?.building, r?.unit, r?.work_type, `${r?.town ?? ''}${r?.state ? ', ' + r.state : ''}`, r?.route, d.routeName(r?.route) ?? '', r?.sales_rep, r?.quote, v.note, r?.notes]
    }))))

  return (
    <div className="print-root fixed inset-0 z-50 overflow-y-auto bg-stone-200 print:static print:bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-stone-300 bg-white px-4 py-2 text-sm">
        <b>Print week of {monDY(monday)}</b>
        {(['both', 'overview', 'sheets'] as const).map(k => (
          <button key={k} onClick={() => setWhat(k)} className={`btn ${what === k ? 'bg-stone-900 text-white hover:bg-stone-800' : ''}`}>
            {k === 'both' ? 'Overview + mechanic sheets' : k === 'overview' ? 'Overview only' : 'Mechanic sheets only'}
          </button>
        ))}
        {inPreview ? <span className="ml-auto text-xs text-stone-500">Printing and CSV downloads work in the installed app.</span> : (
          <>
            <button className="btn" onClick={exportWeek}>Download CSV</button>
            <button className="btn ml-auto bg-stone-900 font-medium text-white hover:bg-stone-800" onClick={() => window.print()}>Print</button>
          </>
        )}
        <button className="btn" onClick={onClose}>Close</button>
      </div>

      <div className="mx-auto max-w-[1100px] space-y-6 p-6 print:max-w-none print:space-y-0 print:p-0">
        {what !== 'sheets' && (
          <section className="page bg-white p-6 shadow print:p-0 print:shadow-none">
            <h1 className="text-xl font-bold">Repair schedule · {weekLabel(monday, days.length)}</h1>
            <p className="mb-3 text-xs text-stone-500">Printed {new Date().toLocaleDateString()}</p>
            <table className="w-full table-fixed border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="w-32 border border-stone-400 bg-stone-100 px-1.5 py-1 text-left">Mechanic</th>
                  {days.map(day => <th key={day} className="border border-stone-400 bg-stone-100 px-1.5 py-1 text-left">{dayName(day)} {md(day)}</th>)}
                </tr>
              </thead>
              <tbody>
                {booked.map(p => (
                  <tr key={p.id} className="break-inside-avoid">
                    <td className="border border-stone-400 px-1.5 py-1 align-top font-semibold">{p.name}</td>
                    {days.map(day => {
                      const list = d.byCell.get(cellKey(p.id, day)) ?? []
                      return (
                        <td key={day} className="border border-stone-400 px-1.5 py-1 align-top">
                          {d.isOff(p.id, day) && <div className="font-semibold">Vacation</div>}
                          {list.map(v => {
                            const r = d.repairById.get(v.repair_id)
                            return <div key={v.id} className="mb-0.5 leading-tight"><b>{r?.building}</b> <span className="text-stone-600">{round(v.hours)}h · {r?.town}</span></div>
                          })}
                          {list.length > 1 && <div className="text-stone-500">= {cellHours(list)}h</div>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!booked.length && <p className="mt-4 text-sm text-stone-500">Nothing booked this week.</p>}
          </section>
        )}

        {what !== 'overview' && booked.map(p => {
          const total = round(days.reduce((s, day) => s + cellHours(d.byCell.get(cellKey(p.id, day))), 0))
          return (
            <section key={p.id} className="page bg-white p-6 shadow print:p-0 print:shadow-none">
              <div className="flex items-baseline border-b-2 border-stone-800 pb-1">
                <h1 className="text-xl font-bold">{p.name}</h1>
                <span className="ml-3 text-sm">{weekLabel(monday, days.length)}</span>
                <span className="ml-auto text-sm font-semibold">{total} hours</span>
              </div>
              {days.map(day => {
                const list = d.byCell.get(cellKey(p.id, day)) ?? []
                if (!list.length && d.isOff(p.id, day)) return <h2 key={day} className="mt-3 text-sm font-bold">{dayName(day)} {md(day)} <span className="font-normal">· Vacation</span></h2>
                if (!list.length) return null
                return (
                  <div key={day} className="mt-3 break-inside-avoid">
                    <h2 className="mb-1 text-sm font-bold">{dayName(day)} {md(day)} <span className="font-normal text-stone-600">· {cellHours(list)}h</span></h2>
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        {list.map(v => {
                          const r = d.repairById.get(v.repair_id)
                          return (
                            <tr key={v.id} className="border-t border-stone-300 align-top">
                              <td className="w-12 py-1.5 pr-2 text-sm font-bold">{round(v.hours)}h</td>
                              <td className="py-1.5 pr-2">
                                <div className="text-sm font-semibold">{r?.building}</div>
                                <div>{r?.town}{r?.state ? ', ' + r.state : ''} · Route {r?.route ?? '—'}{d.routeName(r?.route) ? ` (${d.routeName(r?.route)})` : ''}</div>
                                <div className="text-stone-600">Unit {r?.unit ?? '—'} · Repair #{r?.repair_number}{r?.quote ? ` · Quote ${r.quote}` : ''}</div>
                              </td>
                              <td className="py-1.5 pr-2">
                                <div>{r?.work_type}</div>
                                {v.note && <div className="mt-0.5"><b>Today:</b> {v.note}</div>}
                                {r?.notes && <div className="mt-0.5 whitespace-pre-wrap"><b>Notes:</b> {r.notes}</div>}
                              </td>
                              <td className="w-28 py-1.5 text-right text-stone-600">
                                <div>Est {r?.est_hours ?? 0}h</div>
                                <div>{r?.sales_rep}</div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              })}
              <div className="mt-6 grid grid-cols-2 gap-6 text-xs text-stone-600">
                <div className="border-t border-stone-400 pt-1">Mechanic signature</div>
                <div className="border-t border-stone-400 pt-1">Hours worked / notes</div>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
