import { today } from './dates'

// Downloads that open in Excel.
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function downloadCSV(name: string, header: string[], rows: unknown[][]) {
  const text = [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n')
  // The BOM makes Excel read accents and symbols correctly.
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}-${today()}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
