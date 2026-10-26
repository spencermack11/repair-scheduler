import { useMemo, useState } from 'react'
import { fmtMoney, round } from '../lib/calc'
import { readRepairExport, type ImportResult } from '../lib/importer'
import { importRepairs, useStore } from '../store'
import { Modal } from './bits'
import type { ImportSummary } from '../backend/types'

// Load a new repair export. Repairs are matched on Repair Number: new ones are added, existing ones get the export's
// latest numbers and status, and your schedule, notes and priority marks are kept. Repairs missing from the file are
// flagged "not in latest export" (never deleted), so their history stays.

export default function ImportDialog({ onClose }: { onClose: () => void }) {
  const repairs = useStore(s => s.repairs)
  const [file, setFile] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<ImportSummary | null>(null)
  const [hover, setHover] = useState(false)

  const read = async (f: File | undefined) => {
    if (!f) return
    setDone(null)
    setFile(f.name)
    if (/\.xlsx?$/i.test(f.name)) {
      setParsed({ rows: [], skipped: 0, error: 'That is an Excel workbook. In Excel choose File > Save As > CSV (Comma delimited), then pick the .csv file here.' })
      return
    }
    setParsed(readRepairExport(await f.text()))
  }

  const preview = useMemo(() => {
    if (!parsed?.rows.length) return null
    const byNum = new Map(repairs.map(r => [r.repair_number, r]))
    const incoming = new Set(parsed.rows.map(r => r.repair_number))
    const added = parsed.rows.filter(r => !byNum.has(r.repair_number))
    const changed = parsed.rows.filter(r => {
      const c = byNum.get(r.repair_number)
      return c && (c.stage_rs !== r.stage_rs || c.stage_mc !== r.stage_mc || c.act_hours !== r.act_hours || c.est_hours !== r.est_hours || c.amount !== r.amount)
    })
    const missing = repairs.filter(r => r.in_latest_import && !r.manual && !incoming.has(r.repair_number))
    const amount = parsed.rows.reduce((s, r) => s + r.amount, 0)
    const est = parsed.rows.reduce((s, r) => s + r.est_hours, 0)
    return { added, changed, missing, amount, est }
  }, [parsed, repairs])

  const go = async () => {
    if (!parsed?.rows.length) return
    setBusy(true)
    const out = await importRepairs(parsed.rows)
    setBusy(false)
    if (out) setDone(out)
  }

  return (
    <Modal title="Import repair export" onClose={onClose}>
      {done ? (
        <div className="space-y-3 text-sm">
          <p className="rounded bg-emerald-50 p-3 text-emerald-900">
            Imported. <b>{done.added}</b> new, <b>{done.updated}</b> updated{done.missing ? <>, <b>{done.missing}</b> marked not in latest export</> : ''}.
          </p>
          <button className="btn font-medium" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <label onDragOver={e => { e.preventDefault(); setHover(true) }} onDragLeave={() => setHover(false)}
            onDrop={e => { e.preventDefault(); setHover(false); void read(e.dataTransfer.files[0]) }}
            className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed p-6 text-center ${hover ? 'border-sky-500 bg-sky-50' : 'border-stone-300 hover:bg-stone-50'}`}>
            <span className="font-medium">{file ?? 'Choose the repair export CSV'}</span>
            <span className="text-xs text-stone-500">or drop it here. Same columns as repair_jobs_….csv</span>
            <input type="file" accept=".csv,text/csv,.xlsx,.xls" className="sr-only" onChange={e => void read(e.target.files?.[0])} />
          </label>

          {parsed?.error && <p className="rounded bg-red-50 p-3 text-red-800">{parsed.error}</p>}

          {preview && (
            <div className="space-y-2 rounded border border-stone-200 p-3">
              <p><b>{parsed!.rows.length}</b> repairs in the file · {fmtMoney(preview.amount)} · {round(preview.est)} est. hours{parsed!.skipped ? ` · ${parsed!.skipped} totals/blank rows skipped` : ''}</p>
              <ul className="space-y-0.5 text-stone-700">
                <li><b>{preview.added.length}</b> new</li>
                <li><b>{preview.changed.length}</b> with new status, hours or amount</li>
                <li><b>{preview.missing.length}</b> on the schedule list but not in this file (they'll be flagged, not deleted)</li>
              </ul>
              {!!preview.added.length && (
                <details className="text-xs text-stone-600">
                  <summary className="cursor-pointer">Show new repairs</summary>
                  <ul className="mt-1 max-h-40 overflow-y-auto">{preview.added.map(r => <li key={r.repair_number} className="truncate">{r.repair_number} · {r.building} · {r.work_type}</li>)}</ul>
                </details>
              )}
              {!!preview.missing.length && (
                <details className="text-xs text-stone-600">
                  <summary className="cursor-pointer">Show repairs missing from this file</summary>
                  <ul className="mt-1 max-h-40 overflow-y-auto">{preview.missing.map(r => <li key={r.id} className="truncate">{r.repair_number} · {r.building}</li>)}</ul>
                </details>
              )}
              <p className="text-xs text-stone-500">Your booked days, notes, Hot, Ready and hidden marks are kept. Repairs the export shows as MC or SC complete drop off the to-schedule list.</p>
            </div>
          )}

          <div className="flex gap-2">
            <button className="btn bg-stone-900 font-medium text-white hover:bg-stone-800 disabled:opacity-40" disabled={!preview || busy} onClick={() => void go()}>
              {busy ? 'Importing…' : 'Import'}
            </button>
            <button className="btn" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
