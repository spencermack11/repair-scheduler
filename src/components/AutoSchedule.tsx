import { useEffect, useMemo, useRef, useState } from 'react'
import { ageOf, cellHours, cellKey, fmtHrs, isDone, isReady, ownerOf, round, scopeTip } from '../lib/calc'
import { dayName, md, monD } from '../lib/dates'
import { autoPlan, FOCUS_LABEL, type Focus, type PlanCrew, type PlanJob } from '../lib/autoplan'
import { geocode, placeKey, readLocal, titleCase, writeLocal, type LatLng } from '../lib/places'
import { weekColumns } from '../lib/plan'
import { useDerived } from '../derived'
import { apply, inPreview, loadPlaces, notify, savePlace, useStore } from '../store'
import { Modal } from './bits'

// "Auto schedule": fills the open days of everyone on a Repair week with repairs from the to-schedule list.
// Hot repairs first, then the oldest, keeping each crew's week in one area. Anything already booked stays put and
// the plan is built around it. Shows the plan first; "Book it" puts it on the schedule in one step (Undo takes it back).

const firstName = (n: string | undefined) => (n ?? '').trim().split(/\s+/)[0]

export default function AutoSchedule({ monday, onClose }: { monday: string; onClose: () => void }) {
  const repairs = useStore(s => s.repairs)
  const people = useStore(s => s.people)
  const visits = useStore(s => s.visits)
  const { dayHours, workDays } = useStore(s => s.settings)
  const d = useDerived()
  const [readyOnly, setReadyOnly] = useState(true)
  const [focus, setFocus] = useState<Focus>(() => { try { return (localStorage.getItem('repair-auto-focus') as Focus) || 'balanced' } catch { return 'balanced' } })
  const pickFocus = (f: Focus) => { setFocus(f); try { localStorage.setItem('repair-auto-focus', f) } catch { /* storage off */ } }
  const [skip, setSkip] = useState<Set<string>>(new Set())

  // the days to fill: this week's work days, from today on
  const weekDays = useMemo(() => weekColumns(monday, workDays, () => false).map(c => c.day), [monday, workDays])
  const days = useMemo(() => weekDays.filter(day => day >= d.todayStr), [weekDays, d.todayStr])

  // the crews on a Repair week: crewmates together when both are on Repair, otherwise on their own
  const crews = useMemo(() => {
    const onRepair = (id: string) => d.crewWeek(id, monday)?.kind === 'repair'
    const seen = new Set<string>()
    const out: PlanCrew[] = []
    for (const p of [...people].sort((a, b) => a.sort - b.sort)) {
      if (seen.has(p.id) || !onRepair(p.id)) continue
      const mate = d.partnerOf(p.id)
      const ids = mate && onRepair(mate.id) && !seen.has(mate.id) ? [p.id, mate.id] : [p.id]
      ids.forEach(id => seen.add(id))
      const booked: PlanCrew['booked'] = []
      for (const day of weekDays) for (const id of ids) for (const v of d.byCell.get(cellKey(id, day)) ?? []) {
        const r = d.repairById.get(v.repair_id)
        booked.push({ day, place: r?.town && r.state ? placeKey(r.town, r.state) : null })
      }
      out.push({ ids, name: ids.map(id => firstName(d.personById.get(id)?.name)).join(' & '), booked })
    }
    return out
  }, [people, d, monday, weekDays])
  const crewKey = (c: PlanCrew) => c.ids.join('+')
  // a vacation day counts as full, so nothing new goes on it
  const used = (id: string, day: string) => (d.isOff(id, day) ? dayHours : cellHours(d.byCell.get(cellKey(id, day))))
  const freeOf = (c: PlanCrew) => round(days.reduce((s, day) => s + Math.max(0, Math.min(...c.ids.map(id => dayHours - used(id, day)))), 0) * c.ids.length)

  // Which crew (if any) a started repair belongs to: everyone booked on it from today on is in that one crew.
  // A repair booked on someone else (not on a Repair week, or split over several crews) is left alone.
  const startedBy = (id: string): string | null | undefined => {
    const ahead = (d.byRepair.get(id) ?? []).filter(v => v.day >= d.todayStr)
    if (!ahead.length) return undefined // not started: anyone may take it
    const c = crews.find(c => ahead.every(v => c.ids.includes(v.person_id)))
    return c ? crewKey(c) : null
  }
  // what can go on: crew repairs with hours left; a repair already booked only goes on with the crew that has it
  const candidates = useMemo(() => repairs.filter(r => {
    const p = d.progress.get(r.id)!
    return !isDone(r) && !r.hidden && r.in_latest_import && ownerOf(r) === 'crew' && p.left > 0 && !p.noEstimate && (p.booked === 0 || startedBy(r.id)) && (!readyOnly || isReady(r))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [repairs, d, readyOnly, crews])
  const notReadyCount = useMemo(() => repairs.filter(r => {
    const p = d.progress.get(r.id)!
    return !isDone(r) && !r.hidden && r.in_latest_import && ownerOf(r) === 'crew' && p.left > 0 && !p.noEstimate && p.booked === 0 && !isReady(r)
  }).length, [repairs, d])

  // ---- where the towns are (shared with the map) ----
  const [coords, setCoords] = useState<Record<string, LatLng | null>>({})
  const [cacheReady, setCacheReady] = useState(false)
  const [lookup, setLookup] = useState<{ done: number; total: number } | null>(null)
  useEffect(() => {
    let alive = true
    void loadPlaces().then(shared => { if (alive) { setCoords({ ...readLocal(), ...shared }); setCacheReady(true) } })
    return () => { alive = false }
  }, [])
  const towns = useMemo(() => {
    const m = new Map<string, { city: string; st: string }>()
    for (const r of candidates) if (r.town && r.state) m.set(placeKey(r.town, r.state), { city: titleCase(r.town), st: r.state })
    return m
  }, [candidates])
  const coordsRef = useRef(coords)
  coordsRef.current = coords
  const wanted = [...towns.keys()].join('~')
  useEffect(() => {
    if (!cacheReady || inPreview) return
    let alive = true
    ;(async () => {
      const todo = [...towns].filter(([k]) => coordsRef.current[k] === undefined)
      if (!todo.length) return
      setLookup({ done: 0, total: todo.length })
      const local = readLocal()
      for (let i = 0; i < todo.length && alive; i++) {
        const [key, t] = todo[i]
        try {
          const found = await geocode(t.city, t.st)
          if (!alive) return
          if (found) { local[key] = found; writeLocal(local); void savePlace(key, found.lat, found.lng) }
          setCoords(c => ({ ...c, [key]: found }))
        } catch { break }
        setLookup({ done: i + 1, total: todo.length })
        if (i < todo.length - 1) await new Promise(r => setTimeout(r, 1100)) // OpenStreetMap allows one lookup a second
      }
      if (alive) setLookup(null)
    })()
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheReady, wanted])

  // ---- the plan ----
  const chosen = crews.filter(c => !skip.has(crewKey(c)))
  const plans = useMemo(() => {
    const jobs: PlanJob[] = candidates.map(r => ({
      id: r.id, hours: d.progress.get(r.id)!.left, hot: r.priority, age: ageOf(r, d.todayStr) ?? 0,
      place: r.town && r.state ? placeKey(r.town, r.state) : null, onlyCrew: startedBy(r.id) ?? undefined,
    }))
    return autoPlan({ crews: chosen, jobs, days, dayHours, usedOf: used, sortOf: (id, day) => d.byCell.get(cellKey(id, day))?.length ?? 0, coords, focus })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, chosen.map(crewKey).join(','), days, dayHours, coords, focus, d, visits])

  const allVisits = plans.flatMap(p => p.visits)
  const jobCount = plans.reduce((s, p) => s + p.jobs.length, 0)
  const hotLeft = candidates.filter(r => r.priority && !plans.some(p => p.jobs.some(j => j.id === r.id))).length
  const book = () => {
    if (!allVisits.length) return
    void apply({ add: allVisits, remove: [], update: [] })
    notify(`Booked ${jobCount} repair${jobCount === 1 ? '' : 's'} for ${plans.filter(p => p.jobs.length).length} crew${plans.filter(p => p.jobs.length).length === 1 ? '' : 's'}. Undo takes it all back.`)
    onClose()
  }

  return (
    <Modal title={`Auto schedule · week of ${monD(monday)}`} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <p className="text-stone-600">Fills the open days of everyone on a Repair week. What's already booked stays where it is, and each crew's new repairs are picked near it. 🔥 Hot repairs go first, then the oldest. Nothing is booked until you click <b>Book it</b>, and Undo takes it all back.</p>

        {!days.length ? <p className="rounded bg-amber-50 p-3 text-amber-900">This week has no work days left to fill.</p>
          : !crews.length ? <p className="rounded bg-amber-50 p-3 text-amber-900">Nobody is on a Repair week this week. Mark someone's Repair week on the schedule ("+ Repair week" under their name) and try again.</p>
          : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border border-stone-200 bg-stone-50 p-2">
                <span className="font-medium">Crews:</span>
                {crews.map(c => {
                  const k = crewKey(c)
                  const free = freeOf(c)
                  return (
                    <label key={k} className={`flex items-center gap-1.5 ${free <= 0 ? 'text-stone-400' : ''}`} title={`${fmtHrs(free)} open this week${c.ids.length === 2 ? ' (both together)' : ''}`}>
                      <input type="checkbox" checked={!skip.has(k) && free > 0} disabled={free <= 0}
                        onChange={e => setSkip(s => { const n = new Set(s); if (e.target.checked) n.delete(k); else n.add(k); return n })} />
                      {c.name} <span className="text-xs text-stone-500 tabular-nums">{free > 0 ? `${fmtHrs(free)} open` : 'full'}</span>
                    </label>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-1.5">Priority
                  <select value={focus} onChange={e => pickFocus(e.target.value as Focus)} className="rounded border border-stone-300 px-1.5 py-0.5">
                    {(Object.keys(FOCUS_LABEL) as Focus[]).map(f => <option key={f} value={f}>{FOCUS_LABEL[f]}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-1.5" title="Ready = parts in house">
                  <input type="checkbox" checked={readyOnly} onChange={e => setReadyOnly(e.target.checked)} /> Ready repairs only{readyOnly && notReadyCount ? <span className="text-xs text-stone-500">({notReadyCount} not ready left out)</span> : null}
                </label>
                {lookup && <span className="text-xs text-stone-500">Finding towns on the map… {lookup.done}/{lookup.total} (the plan gets better as they come in)</span>}
              </div>

              {plans.filter(p => p.free > 0).map(p => <CrewCard key={crewKey(p.crew)} plan={p} days={days} />)}
              {!chosen.length && <p className="text-stone-500">Pick at least one crew.</p>}
              {hotLeft > 0 && <p className="rounded bg-amber-50 px-3 py-2 text-amber-900">🔥 {hotLeft} hot repair{hotLeft === 1 ? '' : 's'} didn't fit this week.</p>}

              <div className="sticky bottom-0 -mx-4 -mb-4 flex items-center gap-2 border-t border-stone-200 bg-white px-4 py-2.5">
                <span className="text-stone-600">{jobCount} repair{jobCount === 1 ? '' : 's'} · {fmtHrs(plans.reduce((s, p) => s + p.planned, 0))} of {fmtHrs(plans.reduce((s, p) => s + p.free, 0))} open</span>
                <button className="btn ml-auto" onClick={onClose}>Cancel</button>
                <button className="btn bg-stone-900 font-medium text-white hover:bg-stone-800 disabled:opacity-40" disabled={!allVisits.length} onClick={book}>Book it</button>
              </div>
            </>
          )}
      </div>
    </Modal>
  )
}

function CrewCard({ plan, days }: { plan: ReturnType<typeof autoPlan>[number]; days: string[] }) {
  const d = useDerived()
  const first = plan.crew.ids[0]
  const towns = [...new Set(plan.jobs.map(j => d.repairById.get(j.id)?.town).filter(Boolean).map(t => titleCase(t!)))]
  const far = Math.max(0, ...plan.jobs.map(j => j.milesFromAnchor ?? 0))
  return (
    <div className="rounded border border-stone-300">
      <div className="flex flex-wrap items-baseline gap-x-3 border-b border-stone-200 bg-stone-100 px-3 py-1.5">
        <span className="font-semibold">{plan.crew.name}</span>
        <span className="text-xs tabular-nums text-stone-600">{fmtHrs(plan.planned)} of {fmtHrs(plan.free)} open{plan.crew.ids.length === 2 ? ' (crew hours)' : ''}</span>
        {towns.length > 0 && <span className="min-w-0 truncate text-xs text-stone-600" title={towns.join(', ')}>{towns.join(' · ')}{far > 0 ? ` · within ${far} mi` : ''}</span>}
      </div>
      {!plan.jobs.length && <p className="border-b border-stone-200 px-3 py-2 text-stone-500">Nothing to add: {plan.free > 0 ? 'no repairs left that fit.' : 'the week is full.'}</p>}
      {(plan.jobs.length > 0 || days.some(day => plan.crew.ids.some(id => d.byCell.get(cellKey(id, day))?.length) || plan.crew.ids.some(id => d.isOff(id, day)))) && (
        <div className="grid gap-px bg-stone-200" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
          {days.map(day => {
            const vs = plan.visits.filter(v => v.day === day && v.person_id === first)
            return (
              <div key={day} className="min-w-0 bg-white p-1.5">
                <div className="mb-1 text-xs font-medium text-stone-600">{dayName(day)} {md(day)}</div>
                {plan.crew.ids.filter(id => d.isOff(id, day)).map(id => <div key={id} className="mb-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">🌴 {firstName(d.personById.get(id)?.name)} on vacation</div>)}
                {plan.crew.ids.flatMap(id => d.byCell.get(cellKey(id, day)) ?? []).filter((v, k, all) => all.findIndex(x => x.repair_id === v.repair_id) === k).map(v => {
                  const r = d.repairById.get(v.repair_id)
                  return (
                    <div key={v.id} className="mb-1 rounded border border-dashed border-stone-300 px-1.5 py-1 text-xs text-stone-500" title="Already booked: stays as it is">
                      <div className="flex gap-1"><span className="min-w-0 flex-1 truncate">{r?.priority && '🔥 '}{r?.building ?? 'Repair'}</span><span className="shrink-0 tabular-nums">{round(v.hours)}h</span></div>
                      <div className="truncate">{r?.town ? titleCase(r.town) : 'No town'} · booked</div>
                    </div>
                  )
                })}
                {vs.map(v => {
                  const r = d.repairById.get(v.repair_id)
                  const j = plan.jobs.find(x => x.id === v.repair_id)
                  const age = r ? ageOf(r, d.todayStr) : null
                  return (
                    <div key={v.id} className="mb-1 rounded bg-emerald-50 px-1.5 py-1 text-xs ring-1 ring-emerald-300" title={r ? `${r.building}\n${scopeTip(r)}\n${r.town ?? ''}${age !== null ? `\n${age} days old` : ''}${j?.partial ? '\nPart of a bigger repair: the rest stays on the to-schedule list.' : ''}` : ''}>
                      <div className="flex gap-1"><span className="min-w-0 flex-1 truncate font-semibold">{r?.priority && '🔥 '}{r?.building}</span><span className="shrink-0 tabular-nums">{round(v.hours)}h{plan.crew.ids.length === 2 ? ' ea' : ''}</span></div>
                      <div className="truncate text-stone-600">{r?.town ? titleCase(r.town) : 'No town'}{age !== null ? ` · ${age}d old` : ''}{j?.partial ? ' · part' : ''}</div>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
