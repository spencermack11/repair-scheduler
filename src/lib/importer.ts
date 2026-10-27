import { parseUSDate } from './dates'
import type { ImportedFields } from '../types'

// Reads the repair export (the CSV your system produces) into clean repair records.
// The Repair Name cell holds two lines: the building, then "UNIT - WORK TYPE: description VIA QUOTE 12345".
// Totals rows at the bottom of the export (no repair number) are skipped.

// RFC 4180 CSV: quoted fields may contain commas, quotes ("") and line breaks.
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(f => f.trim() !== ''))
}

const squash = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const money = (s: string | undefined) => {
  const n = Number(squash(s).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1'))
  return Number.isFinite(n) ? n : 0
}
const num = (s: string | undefined) => {
  const t = squash(s)
  if (t === '') return null
  const n = Number(t.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

// "Repair Name" -> building, unit, work type, quote
export function splitRepairName(raw: string) {
  const lines = raw.split(/\r?\n/).map(squash).filter(Boolean)
  const building = lines[0] ?? ''
  const rest = lines.slice(1).join(' ')
  let unit: string | null = null
  let work = rest
  const dash = rest.match(/^(\S+)\s+-\s+(.*)$/)
  if (dash) { unit = dash[1]; work = dash[2] }
  work = work.replace(/^WORK TYPE:\s*/i, '')
  let quote: string | null = null
  // "... VIA QUOTE 43584-1", "... VIA FM QUOTE 39353-1", or cut off by the export: "... VIA QU", "... VIA F", "... VI"
  const q = work.match(/\s+VI(?:A(?:\s+FM?)?(?:\s+(Q[A-Z]*)(?:\s+([\w-]+))?)?)?\s*$/i)
  if (q && q.index !== undefined) {
    // '' = the line reached "VIA…" but the quote number was cut off (so the work type itself is complete)
    quote = q[1] && /^QUOTE$/i.test(q[1]) && q[2] ? q[2] : ''
    work = work.slice(0, q.index)
  }
  return { building, unit, work_type: squash(work), quote }
}

// One spelling per town: "ST PAUL" and "ST. PAUL" become "SAINT PAUL" (the export uses both), likewise STE -> SAINTE,
// MT -> MOUNT, FT -> FORT. Whole words only.
export function normTown(t: string): string {
  // write the full word in the same capitals as the abbreviation: ST -> SAINT, St -> Saint, st -> saint
  const like = (m: string, word: string) => (m === m.toUpperCase() ? word.toUpperCase() : m[0] === m[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word)
  return t.replace(/\s+/g, ' ').trim()
    .replace(/\bST\.?(?=\s)/gi, m => like(m, 'saint'))
    .replace(/\bSTE\.?(?=\s)/gi, m => like(m, 'sainte'))
    .replace(/\bMT\.?(?=\s)/gi, m => like(m, 'mount'))
    .replace(/\bFT\.?(?=\s)/gi, m => like(m, 'fort'))
}

// "INVER GROVE HEIGHTS MN" -> town + state
export function splitTown(raw: string) {
  const t = squash(raw)
  const m = t.match(/^(.*?)[\s,]+([A-Z]{2})$/)
  return m ? { town: normTown(m[1]), state: m[2] } : { town: t ? normTown(t) : null, state: null }
}

// "RS: Ready; MC: Complete; SC: Complete; CC: Pending; AC: Pending" -> each stage's word
export function splitStatus(raw: string) {
  const out = { stage_rs: null, stage_mc: null, stage_sc: null, stage_cc: null, stage_ac: null } as Record<string, string | null>
  for (const part of squash(raw).split(';')) {
    const m = part.match(/^\s*(RS|MC|SC|CC|AC)\s*:\s*(.+?)\s*$/i)
    if (m) out['stage_' + m[1].toLowerCase()] = m[2]
  }
  return out as Pick<ImportedFields, 'stage_rs' | 'stage_mc' | 'stage_sc' | 'stage_cc' | 'stage_ac'>
}

const HEADERS: Record<string, string[]> = {
  number: ['repair number', 'repair no', 'repair #'],
  cust: ['cust', 'customer', 'customer number'],
  name: ['repair name'],
  town: ['town', 'city'],
  rep: ['sales rep', 'salesrep', 'rep'],
  req: ['req date', 'requisition date'],
  amount: ['amount', 'total'],
  est: ['estinstallhours', 'est install hours', 'est hours'],
  act: ['actinstallhours', 'act install hours', 'act hours'],
  inactive: ['daysinactivity', 'days inactivity', 'days inactive'],
  route: ['route'],
  status: ['status'],
}

export interface ImportResult { rows: ImportedFields[]; skipped: number; error: string | null }

export function readRepairExport(text: string): ImportResult {
  const table = parseCSV(text)
  if (table.length < 2) return { rows: [], skipped: 0, error: 'That file is empty.' }
  const head = table[0].map(h => squash(h).toLowerCase())
  const col: Record<string, number> = {}
  for (const [key, names] of Object.entries(HEADERS)) col[key] = head.findIndex(h => names.includes(h))
  if (col.number < 0 || col.name < 0) {
    return { rows: [], skipped: 0, error: 'This doesn\'t look like the repair export: it needs "Repair Number" and "Repair Name" columns.' }
  }
  const get = (r: string[], key: string) => (col[key] >= 0 ? r[col[key]] : undefined)
  const rows: ImportedFields[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const r of table.slice(1)) {
    const repair_number = squash(get(r, 'number'))
    if (!repair_number || seen.has(repair_number)) { skipped++; continue }
    seen.add(repair_number)
    const route = num(get(r, 'route'))
    const inactive = num(get(r, 'inactive'))
    rows.push({
      repair_number,
      customer_number: squash(get(r, 'cust')) || null,
      ...splitRepairName(get(r, 'name') ?? ''),
      ...splitTown(get(r, 'town') ?? ''),
      sales_rep: squash(get(r, 'rep')) || null,
      req_date: parseUSDate(get(r, 'req')),
      amount: money(get(r, 'amount')),
      est_hours: num(get(r, 'est')) ?? 0,
      act_hours: num(get(r, 'act')) ?? 0,
      days_inactive: inactive === null ? null : Math.round(inactive),
      route: route === null ? null : Math.round(route),
      ...splitStatus(get(r, 'status') ?? ''),
    })
  }
  return { rows, skipped, error: rows.length ? null : 'No repairs found in that file.' }
}
