import { useEffect, useState, type ReactNode } from 'react'
import { scopeMaybeCut, ROUTE_MAX_HOURS, billingOf, ageOf, fmtHrs, fmtMoney2, isDone, ownerOf, round } from '../lib/calc'
import { dayName, mdy, monD, mondayOf } from '../lib/dates'
import { spread, spreadPair } from '../lib/plan'
import { useDerived } from '../derived'
import { apply, deleteRepair, updateRepair, updateVisit, useStore } from '../store'
import { Flags, HotButton, HoursBar, ReadyPill, RepDot, readyNote } from './bits'
import type { RepairJob } from '../types'

// Everything about one repair: the export's details, Ready / Hot, hours, every booked day, and your notes.

export default function JobDrawer({ repairId, focusVisit, onClose, onGoToWeek, onEdit }: {
  repairId: string
  focusVisit?: string
  onClose: () => void
  onGoToWeek: (monday: string) => void
  onEdit: (id: string) => void
}) {
  const d = useDerived()
  const r = d.repairById.get(repairId)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  if (!r) return null
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <aside role="dialog" aria-label={`Repair ${r.repair_number}`} className="flex h-full w-full max-w-[520px] flex-col bg-white shadow-2xl">
        <Body key={r.id} r={r} focusVisit={focusVisit} onClose={onClose} onGoToWeek={onGoToWeek} onEdit={onEdit} />
      </aside>
    </div>
  )
}

function Body({ r, focusVisit, onClose, onGoToWeek, onEdit }: { r: RepairJob; focusVisit?: string; onClose: () => void; onGoToWeek: (m: string) => void; onEdit: (id: string) => void }) {
  const [deleting, setDeleting] = useState(false)
  const d = useDerived()
  const people = useStore(s => s.people)
  const { dayHours, workDays } = useStore(s => s.settings)
  const p = d.progress.get(r.id)!
  const visits = d.byRepair.get(r.id) ?? []
  const age = ageOf(r, d.todayStr)
  const [notes, setNotes] = useState(r.notes ?? '')
  useEffect(() => setNotes(r.notes ?? ''), [r.notes])

  // "Book time" form
  const [who, setWho] = useState(() => visits[visits.length - 1]?.person_id ?? '')
  const [start, setStart] = useState(d.todayStr)
  const [total, setTotal] = useState(() => String(p.left > 0 ? p.left : 4))
  const [perDay, setPerDay] = useState(String(dayHours))
  const [withMate, setWithMate] = useState(true)
  const mate = who ? d.partnerOf(who) : null
  const book = () => {
    const hours = Number(total)
    const per = Number(perDay)
    if (!who || !(hours > 0) || !(per > 0) || !start) return
    const vs = mate && withMate
      ? spreadPair({ repairId: r.id, personIds: [who, mate.id], start, hours, perDay: per, workDays, byCell: d.byCell })
      : spread({ repairId: r.id, personId: who, start, hours, perDay: per, workDays, byCell: d.byCell })
    void apply({ add: vs, remove: [], update: [] })
  }
  const sortedPeople = [...people].sort((a, b) => a.name.localeCompare(b.name))

  const field = (label: string, value: ReactNode) => (
    <div className="min-w-0"><dt className="text-[11px] uppercase tracking-wide text-stone-500">{label}</dt><dd className="truncate text-sm" title={typeof value === 'string' || typeof value === 'number' ? String(value) : undefined}>{value || <span className="text-stone-400">—</span>}</dd></div>
  )

  return (
    <>
      <header className="flex items-start gap-2 border-b border-stone-200 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <span className="font-mono">#{r.repair_number}</span>
            {r.customer_number && <span>· Cust {r.customer_number}</span>}
          </div>
          <h2 className="flex items-start gap-1.5 text-lg font-semibold leading-snug"><HotButton job={r} className="mt-0.5 text-xl" /><span className="min-w-0">{r.building || 'Unnamed repair'}</span></h2>
          <div className="text-sm text-stone-700 [overflow-wrap:anywhere]">{r.unit && <span className="font-mono text-stone-500">{r.unit} · </span>}{r.work_type || 'No work type'}{scopeMaybeCut(r) && '…'}</div>
          {scopeMaybeCut(r) && <div className="text-[11px] text-stone-500">The export cuts this description off at about 60 characters. Add the rest to Notes if the crew needs it.</div>}
          <div className="mt-1.5"><Flags job={r} p={p} /></div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <button className="btn" onClick={onClose}>Close</button>
          {r.manual && <button className="btn" onClick={() => onEdit(r.id)}>Edit</button>}
        </div>
      </header>
      {r.manual && deleting && (
        <div className="flex flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900">
          Delete this repair{visits.length ? ` and its ${visits.length} booked day${visits.length === 1 ? '' : 's'}` : ''}? This can't be undone.
          <button className="btn bg-red-700 text-white hover:bg-red-800" onClick={() => { onClose(); void deleteRepair(r.id) }}>Delete</button>
          <button className="btn" onClick={() => setDeleting(false)}>Cancel</button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
          {field('Town', `${r.town ?? ''}${r.state ? ', ' + r.state : ''}`)}
          {field('Route', r.route !== null && <span title={r.route_override !== null ? `Given by a scheduler. Export: ${r.export_route ?? 'no route'}` : undefined}>{d.routeName(r.route) ?? `Route ${r.route}`} <span className="text-stone-500">({r.route}{r.route_override !== null ? ', changed' : ''})</span></span>)}
          {field('Sales rep', r.sales_rep && <span className="flex items-center gap-1.5"><RepDot rep={r.sales_rep} />{r.sales_rep}</span>)}
          {field('Booked (req.)', r.req_date && `${mdy(r.req_date)} · ${age}d ago`)}
          {field('Amount', r.amount === 0 ? 'Full maintenance ($0)' : <span>{fmtMoney2(r.amount)}{billingOf(r) === 'tm' && <span className="text-stone-500"> · T&amp;M</span>}</span>)}
          {field('Quote', r.quote && (/^\d{5,}-\d+$/.test(r.quote) ? r.quote : `${r.quote}…`))}
          {field('Days inactive', r.days_inactive)}
          {field('Last import', r.last_import_at && new Date(r.last_import_at).toLocaleDateString())}
          {field('In latest export', r.in_latest_import ? 'Yes' : 'No — likely closed out')}
        </dl>

        <section className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded border border-stone-200 bg-stone-50 px-3 py-2">
          <ReadyPill job={r} size="md" />
          <span className="text-xs text-stone-600">{isDone(r) ? 'Completed in the system, so it\'s off the to-schedule list.' : <>Parts in house? Click to change. Now {readyNote(r)}.</>}</span>
          {r.parts_ready !== null && <button className="text-xs text-stone-500 underline-offset-2 hover:underline" onClick={() => void updateRepair(r.id, { parts_ready: null })}>Go by the export</button>}
        </section>

        <OwnerBar r={r} />

        <section>
          <h3 className="mb-1.5 text-sm font-semibold">Hours</h3>
          <div className="grid grid-cols-4 gap-2 text-sm tabular-nums">
            <div><div className="text-[11px] uppercase text-stone-500">Estimate</div>{p.noEstimate ? (billingOf(r) === 'fm' ? 'Full maint.' : 'T&M') : fmtHrs(p.est)}</div>
            <div><div className="text-[11px] uppercase text-stone-500">Done</div>{fmtHrs(p.done)}</div>
            <div><div className="text-[11px] uppercase text-sky-700">Booked</div>{fmtHrs(p.booked)}</div>
            <div><div className="text-[11px] uppercase text-stone-500">Left</div><b>{fmtHrs(p.left)}</b></div>
          </div>
          <HoursBar p={p} className="mt-2" />
          <p className="mt-1 text-[11px] text-stone-500">Done is the export's actual hours ({fmtHrs(r.act_hours)}) or past booked days ({fmtHrs(p.pastVisits)}), whichever is more. Booked is today on.</p>
        </section>

        <section>
          <h3 className="mb-1.5 text-sm font-semibold">Booked days <span className="font-normal text-stone-500">({visits.length})</span></h3>
          {!visits.length && <p className="text-sm text-stone-500">Not on the schedule yet. Drag it onto a day, or book time below.</p>}
          <ul className="divide-y divide-stone-100 rounded border border-stone-200">
            {visits.map(v => {
              const past = v.day < d.todayStr
              return (
                <li key={v.id} className={`flex flex-wrap items-center gap-2 px-2 py-1.5 text-sm ${v.id === focusVisit ? 'bg-sky-50' : ''} ${past ? 'text-stone-500' : ''}`}>
                  <button className="w-24 text-left underline-offset-2 hover:underline" title="Show this week" onClick={() => { onGoToWeek(mondayOf(v.day)); onClose() }}>
                    {dayName(v.day)} {monD(v.day)}
                  </button>
                  <select value={v.person_id} onChange={e => void updateVisit(v.id, { person_id: e.target.value })} className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1 py-0.5 text-sm" aria-label="Mechanic">
                    {sortedPeople.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <NumberBox value={v.hours} onSave={h => void updateVisit(v.id, { hours: h })} />
                  <input type="date" value={v.day} onChange={e => e.target.value && void updateVisit(v.id, { day: e.target.value })} className="rounded border border-stone-300 px-1 py-0.5 text-xs" aria-label="Day" />
                  <button className="rounded px-1.5 text-stone-500 hover:bg-red-50 hover:text-red-700" title="Remove this day" onClick={() => void apply({ add: [], remove: [v.id], update: [] })}>✕</button>
                  <NoteBox value={v.note} onSave={n => void updateVisit(v.id, { note: n })} />
                </li>
              )
            })}
          </ul>
        </section>

        <section className="rounded border border-stone-200 bg-stone-50 p-3">
          <h3 className="mb-2 text-sm font-semibold">Book time</h3>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <label className="col-span-2 flex flex-col text-xs text-stone-600">Mechanic
              <select value={who} onChange={e => setWho(e.target.value)} className="rounded border border-stone-300 bg-white px-1 py-1 text-sm text-stone-900">
                <option value="">Choose…</option>
                {sortedPeople.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
            <label className="col-span-2 flex flex-col text-xs text-stone-600">Starting
              <input type="date" value={start} onChange={e => setStart(e.target.value)} className="rounded border border-stone-300 px-1 py-1 text-sm text-stone-900" />
            </label>
            <label className="flex flex-col text-xs text-stone-600">{mate && withMate ? 'Crew total hours' : 'Total hours'}
              <input type="number" min="0.5" step="0.5" value={total} onChange={e => setTotal(e.target.value)} className="rounded border border-stone-300 px-1 py-1 text-sm text-stone-900" />
            </label>
            <label className="flex flex-col text-xs text-stone-600">{mate && withMate ? 'Most per day, each' : 'Most per day'}
              <input type="number" min="0.5" step="0.5" max="24" value={perDay} onChange={e => setPerDay(e.target.value)} className="rounded border border-stone-300 px-1 py-1 text-sm text-stone-900" />
            </label>
            {mate && (
              <label className="col-span-2 flex items-center gap-1.5 text-sm sm:col-span-4">
                <input type="checkbox" checked={withMate} onChange={e => setWithMate(e.target.checked)} /> Split with crewmate {mate.name} (half each, same days)
              </label>
            )}
            <button className="btn col-span-2 self-end bg-stone-900 font-medium text-white hover:bg-stone-800 disabled:opacity-40" disabled={!who || !(Number(total) > 0)} onClick={book}>Book it</button>
          </div>
          <p className="mt-1.5 text-[11px] text-stone-500">Tops each work day ({workDays === 4 ? 'Mon–Thu' : workDays === 5 ? 'Mon–Fri' : 'Mon–Sat'}) up to "Most per day" from the start date, skipping days that are already that full. More than {dayHours}h a day shows red on the schedule.</p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Notes</h3>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} onBlur={() => { if ((r.notes ?? '') !== notes) void updateRepair(r.id, { notes: notes.trim() ? notes : null }) }}
            rows={3} placeholder="Access, parts, contact, anything the mechanic should know…" className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm" />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={r.priority} onChange={e => void updateRepair(r.id, { priority: e.target.checked })} /> 🔥 Hot (top of the list)</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={r.hidden} onChange={e => void updateRepair(r.id, { hidden: e.target.checked })} /> Hide from the to-schedule list</label>
          </div>
          <p className="text-[11px] text-stone-500">Notes, Hot, Ready and hidden are yours: importing a new export never changes them.</p>
          {r.manual && !deleting && <button className="text-xs text-red-700 underline-offset-2 hover:underline" onClick={() => setDeleting(true)}>Delete this repair…</button>}
        </section>
      </div>
    </>
  )
}

function NumberBox({ value, onSave }: { value: number; onSave: (n: number) => void }) {
  const [s, setS] = useState(String(value))
  useEffect(() => setS(String(value)), [value])
  const commit = () => { const n = round(Number(s)); if (n > 0 && n <= 24 && n !== value) onSave(n); else setS(String(value)) }
  return (
    <label className="flex items-center gap-0.5 text-xs">
      <input type="number" min="0.5" max="24" step="0.5" value={s} onChange={e => setS(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="w-14 rounded border border-stone-300 px-1 py-0.5 text-sm tabular-nums" aria-label="Hours" />h
    </label>
  )
}

function NoteBox({ value, onSave }: { value: string | null; onSave: (n: string | null) => void }) {
  const [s, setS] = useState(value ?? '')
  useEffect(() => setS(value ?? ''), [value])
  return (
    <input value={s} onChange={e => setS(e.target.value)} onBlur={() => { if (s !== (value ?? '')) onSave(s.trim() ? s : null) }}
      placeholder="Note for this day" className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-stone-200 focus:border-stone-300 focus:bg-white" />
  )
}

// Who does this repair: a route mechanic, or the repair crews (the to-schedule list). Schedulers can give it to any
// route mechanic, including one other than the export's route, or a repair with no route at all.
function OwnerBar({ r }: { r: RepairJob }) {
  const d = useDerived()
  const routes = useStore(s => s.routes)
  const owner = ownerOf(r)
  const mech = d.routeName(r.route) ?? (r.route !== null ? `route ${r.route}` : null)
  const moved = r.owner !== null || r.route_override !== null
  const why = r.route_override !== null
    ? (r.export_route === null ? 'given by a scheduler; no route in the export' : `given by a scheduler; export says ${d.routeLabel(r.export_route)}`)
    : r.owner !== null ? 'moved by a scheduler'
      : owner === 'route' ? `${ROUTE_MAX_HOURS}h or less on a route` : r.route === null ? 'no route in the export' : `more than ${ROUTE_MAX_HOURS}h`
  const options = [...routes].filter(x => x.name.trim()).sort((a, b) => a.name.localeCompare(b.name))
  const giveTo = (n: number) => void updateRepair(r.id, { owner: 'route', route_override: n === r.export_route ? null : n })
  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded border border-stone-200 px-3 py-2 text-sm">
      <span>{owner === 'route' ? <>Route repair for <b>{mech}</b></> : <>Crew repair</>}</span>
      <span className="text-xs text-stone-500">({why})</span>
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {moved && <button className="text-xs text-stone-500 underline-offset-2 hover:underline" onClick={() => void updateRepair(r.id, { owner: null, route_override: null })} title="Undo any moves: go back to the export's route and the 8h rule">Back to automatic</button>}
        <select aria-label={owner === 'route' ? 'Change route mechanic' : 'Give to a route mechanic'} value=""
          onChange={e => { if (e.target.value) giveTo(Number(e.target.value)) }}
          className="rounded border border-stone-300 bg-white px-1.5 py-0.5 text-xs font-medium">
          <option value="">{owner === 'route' ? 'Change mechanic…' : 'Give to route mechanic…'}</option>
          {options.map(x => <option key={x.route} value={x.route} disabled={owner === 'route' && x.route === r.route}>{x.name} ({x.route}){x.route === r.export_route ? ' · export route' : ''}</option>)}
        </select>
        {owner === 'route' && <button className="btn py-0.5 text-xs font-medium" onClick={() => void updateRepair(r.id, { owner: 'crew', route_override: null })}>Move to crew list</button>}
      </span>
    </section>
  )
}
