import type { Manager } from '../types'

// Readable text for any background color: dark text on light colors, white on dark ones (same rule as the crew grid).
export function textOn(hex: string): string {
  const h = hex.replace('#', '')
  if (h.length !== 6) return '#1c1917'
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1c1917' : '#ffffff'
}

export const NO_REP_COLOR = '#d6d3d1'

// Same colors as the elevator scheduler's account_managers table, used when that table can't be read (demo mode).
export const DEFAULT_MANAGERS: Manager[] = [
  { name: 'Thrune', color: '#7030A0', sort: 1 },
  { name: 'LaFlamme', color: '#DB25DB', sort: 2 },
  { name: 'Johnson', color: '#00B0F0', sort: 3 },
  { name: 'Maxson', color: '#FFC000', sort: 4 },
  { name: 'Barker', color: '#843C0B', sort: 5 },
  { name: 'Smith', color: '#C00000', sort: 6 },
  { name: 'Stafford', color: '#00B050', sort: 7 },
  { name: 'Burns', color: '#767171', sort: 8 },
]

// The export names a sales rep in full ("Matt Laflamme"); the crew grid's account managers are last names ("LaFlamme").
// Match on the last name, ignoring case, so each rep gets the same color they have on the crew grid.
export function repMatcher(managers: Manager[]) {
  const byLast = new Map(managers.map(m => [m.name.trim().toLowerCase(), m]))
  const cache = new Map<string, Manager | null>()
  return (rep: string | null | undefined): Manager | null => {
    if (!rep) return null
    const hit = cache.get(rep)
    if (hit !== undefined) return hit
    const words = rep.trim().toLowerCase().split(/\s+/)
    const m = byLast.get(words[words.length - 1]) ?? byLast.get(rep.trim().toLowerCase()) ?? null
    cache.set(rep, m)
    return m
  }
}
