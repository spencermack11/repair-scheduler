// Small date helpers. Every date is a 'yyyy-MM-dd' string in local calendar terms (no time zones involved).

const DAY_MS = 24 * 60 * 60 * 1000
const toUTC = (d: string) => Date.parse(d + 'T00:00:00Z')
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function today(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}
export const addDays = (d: string, k: number) => fromUTC(toUTC(d) + k * DAY_MS)
export const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY_MS)
export const weekday = (d: string) => new Date(toUTC(d)).getUTCDay() // 0 Sunday .. 6 Saturday
export function mondayOf(d: string): string {
  const wd = weekday(d)
  return addDays(d, wd === 0 ? -6 : 1 - wd)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const parts = (d: string) => d.split('-').map(Number) as [number, number, number]
export const dayName = (d: string) => DAYS[weekday(d)]
export const md = (d: string) => { const [, m, dd] = parts(d); return `${m}/${dd}` }
export const mdy = (d: string) => { const [y, m, dd] = parts(d); return `${m}/${dd}/${y}` }
export const monD = (d: string) => { const [, m, dd] = parts(d); return `${MONTHS[m - 1]} ${dd}` }
export const monDY = (d: string) => { const [y, m, dd] = parts(d); return `${MONTHS[m - 1]} ${dd}, ${y}` }
export const weekLabel = (monday: string, days: number) => `${monD(monday)} – ${monD(addDays(monday, days - 1))}, ${parts(addDays(monday, days - 1))[0]}`

// "10/12/2026" (the export's format) -> "2026-10-12"; anything unreadable -> null
export function parseUSDate(s: string | undefined): string | null {
  const m = (s ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (!m) {
    const iso = (s ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
    return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null
  }
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
}
