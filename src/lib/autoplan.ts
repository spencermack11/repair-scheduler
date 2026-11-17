import { round } from './calc'
import { miles, type LatLng } from './places'
import { newId } from '../backend/types'
import type { Visit } from '../types'

// Auto schedule: fill the open hours of the crews on a Repair week with repairs from the to-schedule list.
//
// How it chooses:
// - Every repair gets points for being hot (always first) and for its age (older = more points).
// - Repairs already booked stay where they are. A crew with bookings this week plans around them: their towns are
//   where that crew is, so new repairs are chosen near them, and the rest of a repair it has started (hours still
//   left) can go on with the same crew.
// - A crew with nothing booked is built around one "anchor" repair: the most urgent one nobody has yet. Those crews
//   pick first, so several hot repairs go to different crews instead of one crew driving between them.
// - After that, every pick is the best crew-and-repair pair: urgency minus a cost per mile from where that crew is
//   (its nearest booked repair, or its anchor). So a crew's week stays in one area, oldest repairs there first.
// - Repairs that fit the hours left are preferred. When nothing fits, a crew with at least half a day open takes
//   part of a bigger repair (the rest stays on the to-schedule list).
// - Each crew's open hours are then filled day by day, next to what's already on that day (or the last stop), so a
//   gap on Tuesday gets a repair near Tuesday's booked job. Crewmates get the same hours on the same days.

export type Focus = 'balanced' | 'nearby' | 'oldest'
export const FOCUS_LABEL: Record<Focus, string> = { balanced: 'Balanced', nearby: 'Stay close together', oldest: 'Oldest first' }
// [points per month of age, points lost per mile from the anchor]
const WEIGHTS: Record<Focus, [number, number]> = { balanced: [1, 0.1], nearby: [0.5, 0.3], oldest: [2, 0.03] }
const HOT_POINTS = 100
const UNKNOWN_MILES = 40 // a town not looked up yet counts as this far away (unless it's the same town)

// booked: what the crew already has this week (stays put): the day and the repair's town (place key)
export interface PlanCrew { ids: string[]; name: string; booked?: { day: string; place: string | null }[] }
// onlyCrew: a repair this crew has already started (its ids joined with '+'); only that crew may take more of it
export interface PlanJob { id: string; hours: number; place: string | null; hot: boolean; age: number; onlyCrew?: string }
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
  // where each crew is this week: the towns of its booked repairs, then (for an empty crew) its anchor
  const home: (string | null)[][] = crews.map(c => [...new Set((c.booked ?? []).map(b => b.place))])
  const fromHome = (i: number, place: string | null) => Math.min(...home[i].map(h => dist(h, place)))
  const key = (c: PlanCrew) => c.ids.join('+')
  const pool = new Map(opts.jobs.filter(j => j.hours > 0).map(j => [j.id, j]))
  const minPartial = (i: number) => (dayHours / 2) * crews[i].ids.length
  const allowed = (i: number, job: PlanJob) => !job.onlyCrew || job.onlyCrew === key(crews[i])

  for (let guard = 0; guard < 2000 && pool.size; guard++) {
    let best: { i: number; job: PlanJob; score: number; fits: boolean } | null = null
    for (let i = 0; i < crews.length; i++) {
      if (left[i] <= 0.01) continue
      const empty = !home[i].length
      for (const job of pool.values()) {
        if (!allowed(i, job)) continue
        const fits = job.hours <= left[i] + 0.01
        // an empty crew may start with a repair bigger than its week; otherwise it has to fit (see below)
        if (!fits && !empty) continue
        const score = urgency(job, focus) - (empty ? -1000 : perMile * fromHome(i, job.place))
        if (!best || score > best.score) best = { i, job, score, fits }
      }
    }
    if (!best) {
      // nothing fits anywhere: crews with at least half a day open take part of the best bigger repair near them
      for (let i = 0; i < crews.length; i++) {
        if (left[i] < minPartial(i) || !home[i].length) continue
        let pick: PlanJob | null = null
        let ps = -Infinity
        for (const job of pool.values()) {
          if (!allowed(i, job)) continue
          const s = urgency(job, focus) - perMile * fromHome(i, job.place)
          if (s > ps) { ps = s; pick = job }
        }
        if (pick) { picked[i].push({ job: pick, hours: left[i], partial: true }); left[i] = 0; pool.delete(pick.id) }
      }
      break
    }
    const { i, job, fits } = best
    const hours = fits ? job.hours : left[i]
    picked[i].push({ job, hours: round(hours), partial: !fits })
    if (!home[i].length) home[i].push(job.place)
    left[i] = round(left[i] - hours)
    pool.delete(job.id)
  }

  // lay each crew's repairs out over its open hours, day by day, next to what's already there
  return crews.map((crew, i) => {
    const n = crew.ids.length
    const dayRoom = [...room[i]]
    const visits: Visit[] = []
    const jobs: PlannedJob[] = []
    const chips = new Map<string, number>()
    const rest = [...picked[i]]
    const bookedOn = (day: string) => (crew.booked ?? []).filter(b => b.day === day).map(b => b.place)
    let current: { p: (typeof rest)[number]; each: number; days: string[] } | null = null
    let last: string | null | undefined = (crew.booked ?? []).length ? undefined : null
    const finish = (c: NonNullable<typeof current>) => {
      const near = home[i].length ? Math.round(fromHome(i, c.p.job.place)) : 0
      const known = c.p.job.place !== null && home[i].some(h => h === c.p.job.place || (h && coords[h] && c.p.job.place && coords[c.p.job.place]))
      jobs.push({ id: c.p.job.id, hours: c.p.hours, partial: c.p.partial, days: c.days, milesFromAnchor: known ? near : null })
    }
    for (let d = 0; d < days.length; d++) {
      const day = days[d]
      const there = bookedOn(day)
      let here: string | null | undefined = there.length ? there[there.length - 1] : last
      while (dayRoom[d] > 0.01) {
        if (!current) {
          if (!rest.length) break
          // the next repair: nearest to where the crew is that day; with nowhere yet, the most urgent
          // (a repair the crew already started goes on first, so it isn't left hanging)
          let k = rest.findIndex(r => r.job.onlyCrew)
          if (k < 0) k = 0
          else { const p = rest.splice(k, 1)[0]; rest.unshift(p); k = 0 }
          for (let x = 1; x < rest.length && !rest[0].job.onlyCrew; x++) {
            const better = here === undefined
              ? urgency(rest[x].job, focus) > urgency(rest[k].job, focus)
              : dist(here, rest[x].job.place) < dist(here, rest[k].job.place) ||
                (dist(here, rest[x].job.place) === dist(here, rest[k].job.place) && urgency(rest[x].job, focus) > urgency(rest[k].job, focus))
            if (better) k = x
          }
          const p = rest.splice(k, 1)[0]
          current = { p, each: round(p.hours / n), days: [] }
        }
        const h = round(Math.min(current.each, dayRoom[d]))
        for (const id of crew.ids) {
          const ck = id + '|' + day
          const sort = chips.get(ck) ?? opts.sortOf?.(id, day) ?? 0
          chips.set(ck, sort + 1)
          visits.push({ id: newId(), repair_id: current.p.job.id, person_id: id, day, hours: h, sort, note: null })
        }
        if (!current.days.includes(day)) current.days.push(day)
        dayRoom[d] = round(dayRoom[d] - h)
        current.each = round(current.each - h)
        here = last = current.p.job.place
        if (current.each <= 0.01) { finish(current); current = null }
      }
    }
    if (current) finish(current)
    return { crew, free: capacity[i], planned: round(capacity[i] - left[i]), jobs, visits }
  })
}
