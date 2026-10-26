import type { ReactNode } from 'react'
import { TONE, exportSaysReady, flagsOf, isReady, round, type Progress } from '../lib/calc'
import { NO_REP_COLOR, textOn } from '../lib/colors'
import { updateRepair, useStore } from '../store'
import { useDerived } from '../derived'
import type { RepairJob } from '../types'

export function RepDot({ rep, size = 10 }: { rep: string | null; size?: number }) {
  const { repOf } = useDerived()
  const c = repOf(rep)?.color ?? NO_REP_COLOR
  return <span aria-hidden className="inline-block shrink-0 rounded-full ring-1 ring-black/20" style={{ width: size, height: size, background: c }} />
}

export function repColors(color: string | undefined) {
  const bg = color ?? NO_REP_COLOR
  return { bg, fg: textOn(bg) }
}

export function Flags({ job, p, max = 9 }: { job: RepairJob; p: Progress; max?: number }) {
  const { todayStr } = useDerived()
  const { agingDays, inactiveDays } = useStore(s => s.settings)
  const flags = flagsOf(job, p, todayStr, agingDays, inactiveDays).slice(0, max)
  if (!flags.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map(f => (
        <span key={f.key} className={`rounded px-1.5 py-px text-[11px] font-medium ring-1 ${TONE[f.tone]}`}>{f.label}</span>
      ))}
    </span>
  )
}

// Done (dark) + booked (blue) + left (empty) against the estimate.
export function HoursBar({ p, className = '' }: { p: Progress; className?: string }) {
  const total = Math.max(p.est, p.done + p.booked, 0.0001)
  const pct = (n: number) => `${Math.min(100, (n / total) * 100)}%`
  return (
    <div className={`flex h-1.5 overflow-hidden rounded-full bg-stone-200 ${className}`}
      title={`Estimate ${round(p.est)}h · done ${round(p.done)}h · booked ${round(p.booked)}h · left ${round(p.left)}h`}>
      <div className="bg-stone-600" style={{ width: pct(p.done) }} />
      <div className="bg-sky-500" style={{ width: pct(p.booked) }} />
    </div>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-10" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label={title} className={`w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} rounded-lg bg-white shadow-xl`}>
        <div className="flex items-center border-b border-stone-200 px-4 py-2.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn ml-auto" onClick={onClose}>Close</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-stone-500">{label}</div>
      <div className="text-lg font-semibold leading-tight tabular-nums">{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  )
}

// Ready = parts in house. Click to flip. Your choice sticks through imports.
export function ReadyPill({ job, size = 'sm' }: { job: RepairJob; size?: 'sm' | 'md' }) {
  const ready = isReady(job)
  const auto = job.parts_ready === null
  const tip = `${ready ? 'Ready: parts are in house.' : 'Not ready: waiting on parts.'} ${auto ? `From the export (${job.stage_rs ?? 'no status'}).` : 'Set by you.'} Click to change.`
  return (
    <button type="button" title={tip} aria-pressed={ready}
      onClick={e => { e.stopPropagation(); void updateRepair(job.id, { parts_ready: !ready }) }}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium ring-1 ${size === 'md' ? 'px-2.5 py-0.5 text-sm' : 'px-1.5 text-[11px]'} ${ready ? 'bg-emerald-50 text-emerald-800 ring-emerald-300 hover:bg-emerald-100' : 'bg-amber-50 text-amber-900 ring-amber-300 hover:bg-amber-100'}`}>
      <span aria-hidden className={`inline-block h-1.5 w-1.5 rounded-full ${ready ? 'bg-emerald-600' : 'bg-amber-500'}`} />
      {ready ? 'Ready' : 'Not ready'}
    </button>
  )
}
export const readyNote = (job: RepairJob) => (job.parts_ready === null ? `from the export (${job.stage_rs ?? 'no status'})` : exportSaysReady(job) === job.parts_ready ? 'set by you (matches the export)' : `set by you (export says ${job.stage_rs ?? 'nothing'})`)

// 🔥 Hot toggle. Hot repairs sit at the top of the to-schedule list.
export function HotButton({ job, className = '' }: { job: RepairJob; className?: string }) {
  return (
    <button type="button" aria-pressed={job.priority} title={job.priority ? 'Hot. Click to unmark.' : 'Mark as hot'}
      onClick={e => { e.stopPropagation(); void updateRepair(job.id, { priority: !job.priority }) }}
      className={`shrink-0 rounded leading-none ${job.priority ? '' : 'opacity-25 grayscale hover:opacity-70'} ${className}`}>🔥</button>
  )
}
