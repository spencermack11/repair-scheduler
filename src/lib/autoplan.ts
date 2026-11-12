import { round } from './calc'
import { miles, type LatLng } from './places'
import { newId } from '../backend/types'
import type { Visit } from '../types'

// Auto schedule: fill the open hours of the crews on a Repair week with repairs from the to-schedule list.
//
// How it chooses:
// - Every repair gets points for being hot (always first) and for its age (older = more points).
// - Each crew's week is built around one "anchor" repair: the most urgent one nobody has yet. Crews with nothing
//   yet pick first, so several hot repairs go to different crews instead of one crew driving between them.
// - After that, every pick is the best crew-and-repair pair: urgency minus a cost per mile from that crew's anchor.
//   So a crew's week stays in one area, and the oldest repairs in that area go first.
// - Repairs that fit the hours left are preferred. When nothing fits, a crew with at least half a day open takes
//   part of a bigger repair (the rest stays on the to-schedule list).
// - Each crew then does its repairs in driving order (nearest next) from the anchor, filling day after day.
//   Crewmates get the same hours on the same days, like a drop on the schedule.

export type Focus = 'balanced' | 'nearby' | 'oldest'
export const FOCUS_LABEL: Record<Focus, string> = { balanced: 'Balanced', nearby: 'Stay close together', oldest: 'Oldest first' }
// [points per month of age, points lost per mile from the anchor]
const WEIGHTS: Record<Focus, [number, number]> = { balanced: [1, 0.1], nearby: [0.5, 0.3], oldest: [2, 0.03] }
const HOT_POINTS = 100
const UNKNOWN_MILES = 40 // a town not looked up yet counts as this far away (unless it's the same town)

export interface PlanCrew { ids: string[]; name: string }
export interface PlanJob { id: string; hours: number; place: string | null; hot: boolean; age: number }
export interface PlannedJob { id: string; hours: number; partial: boolean; days: string[]; milesFromAnchor: number | null }
export interface CrewPlan { crew: PlanCrew; free: number; planned: number; jobs: PlannedJob[]; visits: Visit[] }

export function urgency(j: PlanJob, focus: Focus) {
  return (j.hot ? HOT_POINTS : 0) + (WEIGHTS[focus][0] * Math.min(Math.max(j.age, 0), 730)) / 30
}

export function autoPlan(opts: {
  crews: PlanCrew[]
  jobs: PlanJob[]
  days: string[] // the work days to fill, in order
  dayHours: number
  usedOf: (personId: string, day: string) => number // hours already booked
  sortOf?: (personId: string, day: string) => number // how many chips are already in that cell
  coords: Record<string, LatLng | null | undefined>
  focus: Focus
}): CrewPlan[] {
  const { crews, days, dayHours, usedOf, coords, focus } = opts
  const perMile = WEIGHTS[focus][1]
  const dist = (a: string | null, b: string | null): number => {
    if (a && a === b) return 0
    const pa = a ? coords[a] : null
    const pb = b ? coords[b] : null
    return pa && pb ? miles(pa, pb) : UNKNOWN_MILES
  }

  // open hours per person per day: a crew works the same hours, so it's what the busier one has left
  const room = crews.map(c => days.map(day => round(Math.max(0, Math.min(...c.ids.map(id => dayHours - usedOf(id, day)))))))
  const capacity = room.map((r, i) => round(r.reduce((s, h) => s + h, 0) * crews[i].ids.length)) // crew hours
  const left = [...capacity]
  const picked: { job: PlanJob; hours: number; partial: boolean }[][] = crews.map(() => [])
  const anchor: (PlanJob | null)[] = crews.map(() => null)
  const pool = new Map(opts.jobs.filter(j => j.hours > 0).map(j => [j.id, j]))
  const minPartial = (i: number) => (dayHours / 2) * crews[i].ids.length

  for (let guard = 0; guard < 2000 && pool.size; guard++) {
    let best: { i: number; job: PlanJob; score: number; fits: boolean } | null = null
    for (let i = 0; i < crews.length; i++) {
      if (left[i] <= 0.01) continue
      for (const job of pool.values()) {
        const fits = job.hours <= left[i] + 0.01
        // an empty crew may start with a repair bigger than its week; otherwise it has to fit (see below)
        if (!fits && anchor[i]) continue
        const score = urgency(job, focus) - (anchor[i] ? perMile * dist(anchor[i]!.place, job.place) : 0) + (anchor[i] ? 0 : 1000)
        if (!best || score > best.score) best = { i, job, score, fits }
      }
    }
    if (!best) {
      // nothing fits anywhere: crews with at least half a day open take part of the best bigger repair near them
      for (let i = 0; i < crews.length; i++) {
        if (left[i] < minPartial(i) || !anchor[i]) continue
        let pick: PlanJob | null = null
        let ps = -Infinity
        for (const job of pool.values()) {
          const s = urgency(job, focus) - perMile * dist(anchor[i]!.place, job.place)
          if (s > ps) { ps = s; pick = job }
        }
        if (pick) { picked[i].push({ job: pick, hours: left[i], partial: true }); left[i] = 0; pool.delete(pick.id) }
      }
      break
    }
    const { i, job, fits } = best
    const hours = fits ? job.hours : left[i]
    picked[i].push({ job, hours: round(hours), partial: !fits })
    if (!anchor[i]) anchor[i] = job
    left[i] = round(left[i] - hours)
    pool.delete(job.id)
  }

  // lay each crew's repairs out over its days, in driving order from the anchor
  return crews.map((crew, i) => {
    const list = picked[i]
    const ordered: typeof list = []
    if (list.length) {
      const rest = [...list]
      let here = rest.shift()!
      ordered.push(here)
      while (rest.length) {
        let k = 0
        for (let x = 1; x < rest.length; x++) {
          const dx = dist(here.job.place, rest[x].job.place), dk = dist(here.job.place, rest[k].job.place)
          if (dx < dk || (dx === dk && urgency(rest[x].job, focus) > urgency(rest[k].job, focus))) k = x
        }
        here = rest.splice(k, 1)[0]
        ordered.push(here)
      }
    }
    const n = crew.ids.length
    const dayRoom = [...room[i]]
    const visits: Visit[] = []
    const jobs: PlannedJob[] = []
    const chips = new Map<string, number>()
    let d = 0
    for (const p of ordered) {
      let each = round(p.hours / n) // per person
      const onDays: string[] = []
      while (each > 0.01 && d < days.length) {
        if (dayRoom[d] <= 0.01) { d++; continue }
        const h = round(Math.min(each, dayRoom[d]))
        const day = days[d]
        for (const id of crew.ids) {
          const key = id + '|' + day
          const sort = chips.get(key) ?? opts.sortOf?.(id, day) ?? 0
          chips.set(key, sort + 1)
          visits.push({ id: newId(), repair_id: p.job.id, person_id: id, day, hours: h, sort, note: null })
        }
        onDays.push(day)
        dayRoom[d] = round(dayRoom[d] - h)
        each = round(each - h)
      }
      const anchorPlace = ordered[0].job.place
      jobs.push({
        id: p.job.id, hours: round(p.hours), partial: p.partial, days: onDays,
        milesFromAnchor: p === ordered[0] ? 0 : anchorPlace && p.job.place && coords[anchorPlace] && coords[p.job.place] ? Math.round(dist(anchorPlace, p.job.place)) : anchorPlace === p.job.place ? 0 : null,
      })
    }
    return { crew, free: capacity[i], planned: round(capacity[i] - left[i]), jobs, visits }
  })
}
