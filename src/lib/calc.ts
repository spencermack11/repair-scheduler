import { daysBetween } from './dates'
import type { RepairJob, Visit } from '../types'

// How much of a repair is done, on the schedule, and still to schedule.
// - Done: the larger of the export's actual hours and the hours of visits already in the past
//   (actual hours often lag a few days behind the work, and past visits stop counting once actuals catch up).
// - Booked: visits from today on.
// - Left: estimate minus done minus booked, never below zero.
export interface Progress { est: number; done: number; booked: number; left: number; pastVisits: number; visits: number; fully: boolean; noEstimate: boolean }

export function progressOf(job: RepairJob, visits: Visit[] | undefined, todayStr: string): Progress {
  let past = 0
  let booked = 0
  for (const v of visits ?? []) (v.day < todayStr ? (past += v.hours) : (booked += v.hours))
  const done = Math.max(job.act_hours, past)
  const est = job.est_hours
  const left = Math.max(0, round(est - done - booked))
  return {
    est, done, booked, left, pastVisits: past, visits: visits?.length ?? 0,
    fully: est > 0 ? left <= 0 : booked > 0, noEstimate: !(est > 0),
  }
}

export const round = (n: number) => Math.round(n * 100) / 100
export const fmtHrs = (n: number) => `${round(n).toLocaleString()}h`
export const fmtMoney = (n: number) => n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export const fmtMoney2 = (n: number) => n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

export const ageOf = (job: RepairJob, todayStr: string) => (job.req_date ? daysBetween(job.req_date, todayStr) : null)

// Who owns a repair. Small repairs (ROUTE_MAX_HOURS or less, including 0h time & material and full maintenance)
// belong to the route mechanic; everything else goes to the repair crews. A scheduler can move it either way.
export const ROUTE_MAX_HOURS = 8
export const autoOwner = (job: RepairJob): 'route' | 'crew' => (job.route !== null && job.est_hours <= ROUTE_MAX_HOURS ? 'route' : 'crew')
export const ownerOf = (job: RepairJob): 'route' | 'crew' => (job.owner === 'route' && job.route === null ? 'crew' : job.owner ?? autoOwner(job))

// How the work is billed: $0 = full maintenance (covered by the contract), 0 hours with a $ amount = time & material.
export type Billing = 'fm' | 'tm' | 'quoted'
export const billingOf = (job: RepairJob): Billing => (job.amount === 0 ? 'fm' : job.est_hours === 0 ? 'tm' : 'quoted')
export const BILLING_LABEL: Record<Billing, string> = { fm: 'Full maintenance', tm: 'Time & material', quoted: 'Booked' }

// What to show where the hours left would go, when there's no estimate to count down.
export const hoursLabel = (job: RepairJob, p: Progress) => (p.noEstimate ? (billingOf(job) === 'fm' ? 'FM' : 'T&M') : fmtHrs(p.left))

// The export cuts the unit / work type / quote line off at about 60 characters, so long scopes arrive incomplete.
// 'work' = the description itself was cut (no quote made it in); 'quote' = only the quote number at the end was cut.
export function scopeCut(job: RepairJob): 'work' | 'quote' | null {
  if (job.manual) return null
  if (job.quote !== null) return /^\d{5,}-\d+$/.test(job.quote) ? null : 'quote'
  return `${job.unit ?? ''} - WORK TYPE: ${job.work_type}`.length >= 50 ? 'work' : null
}
export const scopeMaybeCut = (job: RepairJob) => scopeCut(job) === 'work'
// The whole scope as one line, for hover text.
export function scopeTip(job: RepairJob) {
  const cut = scopeCut(job)
  return `${job.unit ? job.unit + ' · ' : ''}${job.work_type || 'No work type'}${cut === 'work' ? '…' : ''}${job.quote ? ` (quote ${job.quote}${cut === 'quote' ? '…' : ''})` : ''}` +
    (cut === 'work' ? '\n(The export cuts this description off. Your system has the full scope.)' : '')
}

export const stageDone = (v: string | null) => (v ?? '').toLowerCase().startsWith('complete')
// Done = the system shows MC, SC, CC or AC complete. Done repairs never need scheduling, so they're left off the lists.
export const isDone = (job: RepairJob) => stageDone(job.stage_mc) || stageDone(job.stage_sc) || stageDone(job.stage_cc) || stageDone(job.stage_ac)
// Ready = parts are in house. Your own mark wins; until you set one, the export's Ready / Assigned count as ready.
export const exportSaysReady = (job: RepairJob) => /^(ready|assign)/i.test((job.stage_rs ?? '').trim())
export const isReady = (job: RepairJob) => job.parts_ready ?? exportSaysReady(job)

// Warning flags shown on cards and in the jobs table.
export interface Flag { key: string; label: string; tone: 'red' | 'amber' | 'sky' | 'stone' }
export function flagsOf(job: RepairJob, p: Progress, todayStr: string, agingDays: number, inactiveDays: number): Flag[] {
  const out: Flag[] = []
  const age = ageOf(job, todayStr)
  if (age !== null && age >= 0 && age <= 7) out.push({ key: 'new', label: 'New', tone: 'sky' })
  if (age !== null && age >= agingDays * 2) out.push({ key: 'age', label: `${age} days old`, tone: 'red' })
  else if (age !== null && age >= agingDays) out.push({ key: 'age', label: `${age} days old`, tone: 'amber' })
  if (job.days_inactive !== null && job.days_inactive >= inactiveDays) out.push({ key: 'idle', label: `Idle ${job.days_inactive}d`, tone: 'amber' })
  const billing = billingOf(job)
  if (billing === 'fm') out.push({ key: 'fm', label: 'Full maintenance', tone: 'stone' })
  else if (billing === 'tm') out.push({ key: 'tm', label: 'Time & material', tone: 'stone' })
  if (p.est > 0 && p.done > p.est) out.push({ key: 'over', label: `Over by ${round(p.done - p.est)}h`, tone: 'red' })
  if (job.manual) out.push({ key: 'manual', label: /^M\d+$/i.test(job.repair_number) ? 'Not in system yet' : 'Added by hand', tone: 'sky' })
  else if (!job.in_latest_import) out.push({ key: 'gone', label: 'Not in latest export', tone: 'stone' })
  return out
}

export const TONE: Record<Flag['tone'], string> = {
  red: 'bg-red-100 text-red-800 ring-red-200',
  amber: 'bg-amber-100 text-amber-900 ring-amber-200',
  sky: 'bg-sky-100 text-sky-900 ring-sky-200',
  stone: 'bg-stone-100 text-stone-700 ring-stone-200',
}

// Group visits by repair, and by person+day, once per render.
export function indexVisits(visits: Visit[]) {
  const byRepair = new Map<string, Visit[]>()
  const byCell = new Map<string, Visit[]>()
  for (const v of visits) {
    let a = byRepair.get(v.repair_id); if (!a) byRepair.set(v.repair_id, (a = [])); a.push(v)
    const k = cellKey(v.person_id, v.day)
    let b = byCell.get(k); if (!b) byCell.set(k, (b = [])); b.push(v)
  }
  for (const list of byCell.values()) list.sort((x, y) => x.sort - y.sort || x.id.localeCompare(y.id))
  for (const list of byRepair.values()) list.sort((x, y) => x.day.localeCompare(y.day))
  return { byRepair, byCell }
}
export const cellKey = (personId: string, day: string) => `${personId}|${day}`
export const cellHours = (list: Visit[] | undefined) => round((list ?? []).reduce((s, v) => s + v.hours, 0))

// Value of a visit, pro-rated from the repair's dollar amount by hours (for weekly dollar totals).
export const visitValue = (job: RepairJob | undefined, hours: number) => (job && job.est_hours > 0 ? (job.amount * hours) / job.est_hours : 0)
