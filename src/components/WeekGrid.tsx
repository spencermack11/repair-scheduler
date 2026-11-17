import { useMemo, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { cellHours, cellKey, fmtHrs, isDone, isReady, round, scopeTip } from '../lib/calc'
import { addDays, dayName, md, monD, mondayOf } from '../lib/dates'
import { dragged, endDrag, readDrop, startDrag } from '../lib/drag'
import { nextWorkday, spread, spreadPair, weekColumns } from '../lib/plan'
import { newId } from '../backend/types'
import { useDerived } from '../derived'
import { apply, getState, isDemo, markRepairWeek, notify, setSettings, toggleDayOff, useStore } from '../store'
import { withPair } from '../lib/crews'
import { repColors } from './bits'
import type { CrewCell, Person, Visit } from '../types'

// The week: mechanics down the side (grouped by crew, same as the crew grid), days across.
// Each day shows its repairs as chips colored by sales rep, and a bar of hours used against a full day.

export type RowsMode = 'repair' | 'all'

// Hours of a repair still to book after a drop: spread over one mechanic, or both crewmates, from `from` on.
interface Offer { repairId: string; personIds: string[]; from: string; hours: number; name: string }

export default function WeekGrid({ monday, rowsMode, onOpen, armed, onArm }: {
  monday: string
  rowsMode: RowsMode
  onOpen: (repairId: string, visitId?: string) => void
  armed: string | null
  onArm: (id: string | null) => void
}) {
  const groups = useStore(s => s.groups)
  const people = useStore(s => s.people)
  const visits = useStore(s => s.visits)
  const { dayHours, workDays, oneDayMax } = useStore(s => s.settings)
  const d = useDerived()
  const [over, setOver] = useState<string | null>(null)
  const [offer, setOffer] = useState<Offer | null>(null)

  const columns = useMemo(() => {
    const bookedDays = new Set(visits.map(v => v.day))
    return weekColumns(monday, workDays, day => bookedDays.has(day))
  }, [monday, workDays, visits])
  const days = columns.map(c => c.day)
  const offDay = new Set(columns.filter(c => c.off).map(c => c.day))
  const weekEnd = addDays(monday, 6)

  // people who have anything this week: a Repair week on the crew grid, or repairs booked
  const busyIds = useMemo(() => new Set(visits.filter(v => v.day >= monday && v.day <= weekEnd).map(v => v.person_id)), [visits, monday, weekEnd])
  const sections = useMemo(() => {
    const show = (p: Person) => rowsMode === 'all' || busyIds.has(p.id) || d.crewWeek(p.id, monday)?.kind === 'repair'
    const known = new Set(groups.map(g => g.id))
    const list = [...groups].sort((a, b) => a.sort - b.sort).map(g => ({ id: g.id, name: g.name, members: people.filter(p => p.group_id === g.id && show(p)).sort((a, b) => a.sort - b.sort) }))
    const loose = people.filter(p => !known.has(p.group_id) && show(p))
    if (loose.length) list.push({ id: '_', name: 'Other', members: loose })
    return list.filter(s => s.members.length)
  }, [groups, people, rowsMode, busyIds, d, monday])
  const shownCount = sections.reduce((s, x) => s + x.members.length, 0)

  // ---- placing work -------------------------------------------------------
  // A crew of two works a repair together, so a drop on one of them is split evenly with the crewmate
  // (unless the crewmate is on vacation or out that week). A job that fits in a day (each share up to the
  // "book in one day" setting) goes on that day in full; a bigger one fills the day and offers to spread the rest.
  const placeRepair = (repairId: string, personId: string, day: string) => {
    const job = d.repairById.get(repairId)
    const p = d.progress.get(repairId)
    if (!job || !p) return
    const wanted = p.left > 0 ? p.left : 4
    const me = d.personById.get(personId)
    if (d.isOff(personId, day)) { notify(`${firstName(me?.name)} is on vacation ${dayName(day)} ${md(day)}. Nothing was booked.`); return }
    const mate = d.partnerOf(personId)
    const mateOffToday = !!mate && d.isOff(mate.id, day)
    const mateAway = !!mate && (mateOffToday || ['vacation', 'out'].includes(d.crewWeek(mate.id, mondayOf(day))?.kind ?? ''))
    const crew = mate && !mateAway ? [personId, mate.id] : [personId]
    const share = wanted / crew.length
    const usedOf = (pid: string) => cellHours(d.byCell.get(cellKey(pid, day)))
    const busiest = Math.max(...crew.map(usedOf))
    const free = round(dayHours - busiest)
    const each = round(Math.min(24, share <= oneDayMax ? share : Math.min(share, free > 0 ? free : dayHours)))
    const add: Visit[] = crew.map(pid => ({ id: newId(), repair_id: repairId, person_id: pid, day, hours: each, sort: d.byCell.get(cellKey(pid, day))?.length ?? 0, note: null }))
    void apply({ add, remove: [], update: [] })
    const names = crew.map(pid => firstName(d.personById.get(pid)?.name)).join(' & ')
    const over = crew.filter(pid => usedOf(pid) + each > dayHours).map(pid => firstName(d.personById.get(pid)?.name))
    if (mate && mateOffToday) notify(`${firstName(mate.name)} is on vacation ${dayName(day)}, so all of it went to ${firstName(me?.name)}.`)
    else if (mate && mateAway) notify(`${firstName(mate.name)} is ${d.crewWeek(mate.id, mondayOf(day))?.kind === 'vacation' ? 'on vacation' : 'out'} that week, so all of it went to ${firstName(me?.name)}.`)
    else if (over.length) notify(`${over.join(' & ')} now ${over.length > 1 ? 'have' : 'has'} more than ${dayHours}h on ${dayName(day)} ${md(day)}.`)
    else if (crew.length > 1) notify(`Split with ${firstName(mate?.name)}: ${fmtHrs(each)} each.`)
    const rest = round(wanted - each * crew.length)
    setOffer(rest > 0 ? { repairId, personIds: crew, from: nextWorkday(day, workDays), hours: rest, name: names } : null)
  }
  const moveVisit = (visitId: string, personId: string, day: string, copy: boolean) => {
    const v = getState().visits.find(x => x.id === visitId)
    if (!v || (!copy && v.person_id === personId && v.day === day)) return
    const sort = d.byCell.get(cellKey(personId, day))?.length ?? 0
    if (copy) void apply({ add: [{ ...v, id: newId(), person_id: personId, day, sort }], remove: [], update: [] })
    else void apply({ add: [], remove: [], update: [{ id: v.id, before: { person_id: v.person_id, day: v.day, sort: v.sort }, after: { person_id: personId, day, sort } }] })
  }
  const doSpread = () => {
    if (!offer) return
    const vs = offer.personIds.length === 2
      ? spreadPair({ repairId: offer.repairId, personIds: [offer.personIds[0], offer.personIds[1]], start: offer.from, hours: offer.hours, perDay: dayHours, workDays, byCell: d.byCell, isOff: d.isOff })
      : spread({ repairId: offer.repairId, personId: offer.personIds[0], start: offer.from, hours: offer.hours, perDay: dayHours, workDays, byCell: d.byCell, isOff: d.isOff })
    void apply({ add: vs, remove: [], update: [] })
    if (vs.length) notify(`Booked ${fmtHrs(vs.reduce((s, v) => s + v.hours, 0))} for ${offer.name}, ${vs[0].day === vs[vs.length - 1].day ? `on ${monD(vs[0].day)}` : `${monD(vs[0].day)} to ${monD(vs[vs.length - 1].day)}`}.`)
    setOffer(null)
  }

  const onDrop = (e: DragEvent, personId: string, day: string) => {
    e.preventDefault()
    setOver(null)
    const what = readDrop(e)
    endDrag()
    if (!what) return
    if (what.type === 'repair') placeRepair(what.id, personId, day)
    else if (d.isOff(personId, day)) notify(`${firstName(d.personById.get(personId)?.name)} is on vacation ${dayName(day)} ${md(day)}. Clear the vacation day first to book them.`)
    else moveVisit(what.id, personId, day, e.altKey || e.ctrlKey || e.metaKey)
  }
  const onCellClick = (personId: string, day: string) => {
    if (!armed) return
    placeRepair(armed, personId, day)
    onArm(null)
  }

  const dayTotals = days.map(day => round(visits.filter(v => v.day === day).reduce((s, v) => s + v.hours, 0)))
  const cols = `190px repeat(${days.length}, minmax(150px, 1fr))`

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {offer && (
        <div className="flex flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-1.5 text-sm">
          <span><b>{fmtHrs(offer.hours)}</b> of this repair still isn't booked{offer.personIds.length === 2 ? ` (about ${Math.ceil(offer.hours / (dayHours * 2))} more day${Math.ceil(offer.hours / (dayHours * 2)) === 1 ? '' : 's'} for the crew)` : ''}. Spread it over {offer.name}'s next open {offer.personIds.length === 2 ? `days together, ${dayHours}h each per day` : 'days'}?</span>
          <button className="btn font-medium" onClick={doSpread}>Spread it</button>
          <button className="btn" onClick={() => setOffer(null)}>No thanks</button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid w-full" style={{ gridTemplateColumns: cols, minWidth: 190 + days.length * 150 }}>
          {/* header */}
          <div className="sticky left-0 top-0 z-30 border-b border-r border-stone-300 bg-stone-200 px-3 py-1.5 text-sm font-medium">
            Mechanic <span className="font-normal text-stone-500">({shownCount})</span>
          </div>
          {days.map((day, i) => {
            const isToday = day === d.todayStr
            return (
              <div key={day} className={`sticky top-0 z-20 border-b border-r border-stone-300 px-2 py-1 text-sm ${isToday ? 'bg-sky-200 shadow-[inset_0_-3px_0_0_#0284c7]' : offDay.has(day) ? 'bg-stone-300' : 'bg-stone-200'}`}>
                <div className="font-medium">{dayName(day)} {md(day)}{isToday && <span className="ml-1 text-xs font-normal text-sky-800">today</span>}{offDay.has(day) && <span className="ml-1 text-xs font-normal text-stone-600">off day</span>}</div>
                <div className="text-xs tabular-nums text-stone-600">{fmtHrs(dayTotals[i])} booked</div>
              </div>
            )
          })}

          {!sections.length && (
            <div className="col-span-full p-8 text-center text-sm text-stone-500">
              {rowsMode === 'repair' ? 'Nobody is on a Repair week this week. Switch to "Everyone" to book anyone.' : 'No mechanics found.'}
            </div>
          )}

          {sections.map(s => (
            <Section key={s.id} name={s.name} cols={days.length}>
              {s.members.map(p => {
                const crew = d.crewWeek(p.id, monday)
                const weekUsed = round(days.reduce((sum, day) => sum + cellHours(d.byCell.get(cellKey(p.id, day))), 0))
                const cap = dayHours * (workDays - days.filter(day => !offDay.has(day) && d.isOff(p.id, day)).length)
                return (
                  <Row key={p.id}>
                    <div className="sticky left-0 z-10 flex min-w-0 flex-col justify-center gap-0.5 border-b border-r border-stone-300 bg-white px-3 py-1.5">
                      <div className="truncate text-sm font-medium" title={p.name}>{p.name}</div>
                      <MateSelect personId={p.id} />
                      <div className="flex items-center gap-1.5">
                        <CrewBadge crew={crew} personId={p.id} monday={monday} name={p.name} />
                        <span className={`ml-auto text-xs tabular-nums ${weekUsed > cap ? 'font-semibold text-red-700' : 'text-stone-500'}`} title="Hours booked this week / a full week">{round(weekUsed)}/{cap}h</span>
                      </div>
                    </div>
                    {days.map(day => {
                      const key = cellKey(p.id, day)
                      const list = d.byCell.get(key) ?? []
                      const used = cellHours(list)
                      const vacationDay = d.isOff(p.id, day)
                      const blocked = vacationDay || crew?.kind === 'vacation' || crew?.kind === 'out'
                      const onJob = crew?.kind === 'job'
                      return (
                        <div key={day}
                          onDragOver={e => { if (dragged()) { e.preventDefault(); e.dataTransfer.dropEffect = e.altKey || e.ctrlKey || e.metaKey ? 'copy' : 'move'; if (over !== key) setOver(key) } }}
                          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(o => (o === key ? null : o)) }}
                          onDrop={e => onDrop(e, p.id, day)}
                          onClick={() => onCellClick(p.id, day)}
                          className={`group relative flex min-h-[76px] min-w-0 flex-col gap-1 border-b border-r border-stone-300 p-1 ${vacationDay ? 'bg-amber-50 ' : ''}${over === key ? 'bg-sky-100 outline-2 -outline-offset-2 outline-sky-500' : day === d.todayStr ? 'bg-sky-50' : onJob || offDay.has(day) ? 'bg-stone-100' : 'bg-white'} ${armed ? 'cursor-copy hover:bg-sky-50' : ''}`}
                          style={blocked && over !== key ? { backgroundImage: 'repeating-linear-gradient(135deg, rgba(0,0,0,.07) 0 6px, transparent 6px 12px)' } : undefined}>
                          <DayOffToggle personId={p.id} day={day} off={vacationDay} booked={used} name={p.name} />
                          {vacationDay && <div className="rounded bg-amber-100 px-1.5 py-1 text-xs font-medium text-amber-900">🌴 Vacation</div>}
                          {list.map(v => <Chip key={v.id} v={v} onOpen={onOpen} />)}
                          <DayBar used={used} cap={vacationDay ? 0 : dayHours} />
                        </div>
                      )
                    })}
                  </Row>
                )
              })}
            </Section>
          ))}
        </div>
      </div>
    </div>
  )
}

const Section = ({ name, cols, children }: { name: string; cols: number; children: ReactNode }) => (
  <>
    <div className="sticky left-0 z-10 border-b border-stone-300 bg-stone-300 px-3 py-0.5 text-sm font-semibold">{name}</div>
    <div className="border-b border-stone-300 bg-stone-300" style={{ gridColumn: `span ${cols}` }} />
    {children}
  </>
)
const Row = ({ children }: { children: ReactNode }) => <>{children}</>

function DayBar({ used, cap }: { used: number; cap: number }) {
  if (!used) return <div className="mt-auto h-1" />
  const pct = Math.min(100, (used / cap) * 100)
  const tone = used > cap ? 'bg-red-500' : used === cap ? 'bg-emerald-500' : 'bg-sky-500'
  return (
    <div className="mt-auto flex items-center gap-1.5" title={`${round(used)} of ${cap} hours booked`}>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${tone}`} style={{ width: `${pct}%` }} /></div>
      <span className={`text-[11px] tabular-nums ${used > cap ? 'font-semibold text-red-700' : 'text-stone-500'}`}>{round(used)}/{cap}h</span>
    </div>
  )
}

// What the crew grid says this person is doing this week.
function CrewBadge({ crew, personId, monday, name }: { crew: CrewCell | undefined; personId: string; monday: string; name: string }) {
  const { crewJobById } = useDerived()
  const [asking, setAsking] = useState(false)
  if (!crew) {
    if (asking) {
      return (
        <span className="flex items-center gap-1 text-[11px]">
          <button className="rounded bg-emerald-700 px-1.5 font-medium text-white hover:bg-emerald-800" title={`Mark ${name} as Repair for the week of ${monD(monday)} on the crew grid${isDemo ? ' (demo)' : ''}`}
            onClick={() => { setAsking(false); void markRepairWeek(personId, monday) }}>Mark on crew grid</button>
          <button className="rounded px-1 text-stone-600 hover:bg-stone-100" onClick={() => setAsking(false)}>Cancel</button>
        </span>
      )
    }
    return (
      <button className="rounded border border-dashed border-stone-400 px-1.5 text-[11px] text-stone-600 hover:bg-stone-100"
        title="Nothing on the crew grid this week. Click to mark this week as Repair there." onClick={() => setAsking(true)}>
        + Repair week
      </button>
    )
  }
  if (crew.kind === 'repair') return <span className="rounded bg-emerald-100 px-1.5 text-[11px] font-medium text-emerald-800" title="On a Repair week on the crew grid">Repair week</span>
  if (crew.kind === 'vacation') return <span className="rounded bg-stone-700 px-1.5 text-[11px] font-medium text-white">Vacation</span>
  if (crew.kind === 'out') return <span className="rounded bg-black px-1.5 text-[11px] font-medium text-white">Out</span>
  const job = crew.job_id ? crewJobById.get(crew.job_id) : undefined
  return <span className="truncate rounded bg-stone-200 px-1.5 text-[11px] text-stone-700" title={`On ${job?.job_number ?? 'a job'} this week${job?.description ? ': ' + job.description : ''}`}>On {job?.job_number ?? 'job'}</span>
}

function Chip({ v, onOpen }: { v: Visit; onOpen: (repairId: string, visitId?: string) => void }) {
  const { repairById, repOf, routeLabel, partnerOf, byCell, personById } = useDerived()
  const r = repairById.get(v.repair_id)
  const { bg, fg } = repColors(repOf(r?.sales_rep)?.color)
  // The crewmate's share of this same repair on this same day, if any: removing this one hands its hours to them.
  const mate = partnerOf(v.person_id)
  const mateVisit = mate ? byCell.get(cellKey(mate.id, v.day))?.find(x => x.repair_id === v.repair_id) : undefined
  const remove = (e: MouseEvent) => {
    e.stopPropagation()
    if (mateVisit && mate) {
      void apply({ add: [], remove: [v.id], update: [{ id: mateVisit.id, before: { hours: mateVisit.hours }, after: { hours: round(mateVisit.hours + v.hours) } }] })
      notify(`Took ${firstName(personById.get(v.person_id)?.name)} off. ${firstName(mate.name)} now has all ${fmtHrs(mateVisit.hours + v.hours)}. Undo puts it back.`)
    } else void apply({ add: [], remove: [v.id], update: [] })
  }
  const tip = r ? `${r.building}\n${scopeTip(r)}\n${r.town ?? ''}${r.state ? ', ' + r.state : ''} · ${routeLabel(r.route)}${r.route !== null ? ` (route ${r.route})` : ''}\n${r.sales_rep ?? ''}\nRepair ${r.repair_number}${v.note ? '\nNote: ' + v.note : ''}\n\nDrag to move · Ctrl/Alt-drag to copy` : 'Repair not found'
  return (
    <div draggable onDragStart={e => { e.stopPropagation(); startDrag(e, { type: 'visit', id: v.id }) }} onDragEnd={endDrag}
      onClick={e => { e.stopPropagation(); onOpen(v.repair_id, v.id) }} title={tip}
      className="group relative cursor-grab rounded px-1.5 py-1 text-xs leading-tight shadow-sm ring-1 ring-black/25 active:cursor-grabbing"
      style={{ background: bg, color: fg }}>
      <div className="flex items-start gap-1">
        <span className="min-w-0 flex-1 truncate font-semibold">{r?.priority && '🔥 '}{r?.building ?? 'Missing repair'}</span>
        <span className="shrink-0 rounded bg-white/85 px-1 text-[11px] font-semibold tabular-nums text-stone-900">{round(v.hours)}h</span>
      </div>
      <div className="truncate opacity-90">{r?.work_type}</div>
      <div className="flex items-center gap-1 truncate opacity-80">
        <span className="truncate">{r?.town}{r && r.route !== null ? ` · ${routeLabel(r.route)}` : ''}</span>
        {v.note && <span title={v.note}>📝</span>}
        {r && isDone(r) && <span title="Completed in the system">✓</span>}
        {r && !isDone(r) && !isReady(r) && <span title="Not ready: waiting on parts" className="rounded bg-white/85 px-1 text-[10px] font-semibold text-amber-800">parts</span>}
      </div>
      <button onClick={remove} aria-label={mateVisit && mate ? `Remove, ${mate.name} takes the hours` : 'Remove from schedule'} title={mateVisit && mate ? `Take off this mechanic: the ${round(v.hours)}h move to ${mate.name}` : 'Remove from schedule (Undo brings it back)'}
        className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 items-center justify-center rounded-full bg-stone-900 text-[10px] leading-none text-white group-hover:flex">×</button>
    </div>
  )
}

// Mark a single vacation day (or clear it): a small button in the cell's corner, shown on hover (always when set).
function DayOffToggle({ personId, day, off, booked, name }: { personId: string; day: string; off: boolean; booked: number; name: string }) {
  const toggle = async (e: MouseEvent) => {
    e.stopPropagation()
    const now = await toggleDayOff(personId, day)
    const who = firstName(name)
    if (now) notify(booked > 0 ? `${who} is off ${dayName(day)} ${md(day)}, but still has ${fmtHrs(booked)} booked that day. Move those repairs to another day.` : `${who} is off ${dayName(day)} ${md(day)} (vacation).`)
    else notify(`${who} is back on ${dayName(day)} ${md(day)}.`)
  }
  return (
    <button onClick={toggle} title={off ? 'Clear the vacation day' : 'Mark a vacation day'} aria-label={off ? `Clear vacation day for ${name}` : `Vacation day for ${name}`}
      className={`absolute z-[1] rounded px-1 text-[11px] leading-5 ${off ? 'right-1 top-1 text-amber-800 hover:bg-amber-200' : 'bottom-0.5 left-1 bg-white text-stone-500 opacity-0 ring-1 ring-stone-300 hover:text-stone-900 focus:opacity-100 group-hover:opacity-100'}`}>
      {off ? '×' : '🌴 Off'}
    </button>
  )
}

const firstName = (n: string | undefined) => (n ?? 'This mechanic').trim().split(/\s+/)[0]

// "w/ Dustin": this mechanic's crewmate, who gets half of every repair dropped on them. Change it if the
// crew grid's order doesn't match who actually works together.
function MateSelect({ personId }: { personId: string }) {
  const { partners, partnerOf } = useDerived()
  const people = useStore(s => s.people)
  const overrides = useStore(s => s.settings.partners)
  const mate = partnerOf(personId)
  const others = [...people].filter(x => x.id !== personId).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <select value={mate?.id ?? ''} aria-label="Crewmate"
      title={mate ? `Crewmate: ${mate.name}. Repairs dropped on either one are split between them. Change if needed.` : 'No crewmate: repairs stay on this person. Pick one to split repairs.'}
      onChange={e => setSettings({ partners: withPair(overrides, partners, personId, e.target.value || null) })}
      className={`-ml-1 w-fit max-w-full truncate rounded border border-transparent bg-transparent px-0.5 text-[11px] hover:border-stone-300 ${mate ? 'text-stone-500' : 'text-amber-700'}`}>
      <option value="">no crewmate</option>
      {others.map(x => <option key={x.id} value={x.id}>w/ {x.name.split(' ')[0]}{others.some(o => o.id !== x.id && o.name.split(' ')[0] === x.name.split(' ')[0]) ? ' ' + (x.name.split(' ')[1] ?? '') : ''}</option>)}
    </select>
  )
}
