import { addDays, weekday } from './dates'
import { cellHours, cellKey, round } from './calc'
import { newId } from '../backend/types'
import type { Visit } from '../types'

// workDays: 4 = Mon–Thu, 5 = Mon–Fri, 6 = Mon–Sat
export const isWorkday = (d: string, workDays: number) => { const w = weekday(d); return w >= 1 && w <= workDays }
export const nextWorkday = (d: string, workDays: number) => { let x = addDays(d, 1); while (!isWorkday(x, workDays)) x = addDays(x, 1); return x }

// The columns for a week: the work days, plus any later day (through Saturday) that has something booked on it.
export function weekColumns(monday: string, workDays: number, hasBooking: (day: string) => boolean): { day: string; off: boolean }[] {
  let last = workDays
  for (let i = workDays; i < 6; i++) if (hasBooking(addDays(monday, i))) last = i + 1
  return Array.from({ length: last }, (_, i) => ({ day: addDays(monday, i), off: i >= workDays }))
}

// Fill one mechanic's days from `start` until `hours` are placed, topping each work day up to `perDay`
// (counting what's already booked there). Full days are skipped. Stops after 30 work days.
export function spread(opts: {
  repairId: string
  personId: string
  start: string
  hours: number
  perDay: number
  workDays: number
  byCell: Map<string, Visit[]>
  sortBase?: number
  isOff?: (personId: string, day: string) => boolean // vacation days are skipped
}): Visit[] {
  const out: Visit[] = []
  let left = round(opts.hours)
  let day = isWorkday(opts.start, opts.workDays) ? opts.start : nextWorkday(opts.start, opts.workDays)
  for (let i = 0; i < 30 && left > 0; i++) {
    const used = cellHours(opts.byCell.get(cellKey(opts.personId, day)))
    const room = opts.isOff?.(opts.personId, day) ? 0 : round(Math.min(24, opts.perDay - used))
    if (room > 0) {
      const h = round(Math.min(room, left))
      out.push({ id: newId(), repair_id: opts.repairId, person_id: opts.personId, day, hours: h, sort: (opts.sortBase ?? 0) + i, note: null })
      left = round(left - h)
    }
    day = nextWorkday(day, opts.workDays)
  }
  return out
}

// The same for a two-person crew: both get equal hours on the same days, `perDay` each at most.
// Days where either one is already full are skipped. `hours` is the crew total (a 40h job = 20h each).
export function spreadPair(opts: {
  repairId: string
  personIds: [string, string]
  start: string
  hours: number
  perDay: number
  workDays: number
  byCell: Map<string, Visit[]>
  isOff?: (personId: string, day: string) => boolean // a day either one is off is skipped
}): Visit[] {
  const out: Visit[] = []
  const [a, b] = opts.personIds
  let left = round(opts.hours)
  let day = isWorkday(opts.start, opts.workDays) ? opts.start : nextWorkday(opts.start, opts.workDays)
  for (let i = 0; i < 30 && left > 0; i++) {
    const off = opts.isOff?.(a, day) || opts.isOff?.(b, day)
    const room = off ? 0 : round(Math.min(24, opts.perDay - cellHours(opts.byCell.get(cellKey(a, day))), opts.perDay - cellHours(opts.byCell.get(cellKey(b, day)))))
    if (room > 0) {
      const each = round(Math.min(room, left / 2))
      for (const pid of [a, b]) out.push({ id: newId(), repair_id: opts.repairId, person_id: pid, day, hours: each, sort: 100 + i, note: null })
      left = round(left - each * 2)
    }
    day = nextWorkday(day, opts.workDays)
  }
  return out
}
