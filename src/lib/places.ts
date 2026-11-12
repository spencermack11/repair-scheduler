import { normTown } from './importer'

// Where towns are. Looked up once with OpenStreetMap's search and remembered in the shared place_cache table
// (and this browser), so the map, the auto-scheduler and the elevator scheduler all reuse them.

export type LatLng = { lat: number; lng: number }

// Same key as the elevator scheduler, so both apps share looked-up towns.
export const placeKey = (city: string, st: string) => `${normTown(city).toLowerCase()}|${st}`
export const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())

export function readLocal(): Record<string, LatLng> { try { return JSON.parse(localStorage.getItem('placeCache') ?? '{}') } catch { return {} } }
export function writeLocal(c: Record<string, LatLng>) { try { localStorage.setItem('placeCache', JSON.stringify(c)) } catch { /* private window */ } }

export async function geocode(city: string, st: string): Promise<LatLng | null> {
  const q = encodeURIComponent(`${city}, ${st}, USA`)
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${q}`, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error('lookup failed')
  const rows = (await res.json()) as { lat: string; lon: string }[]
  return rows.length ? { lat: parseFloat(rows[0].lat), lng: parseFloat(rows[0].lon) } : null
}

// Straight-line miles between two points.
export function miles(a: LatLng, b: LatLng): number {
  const r = (x: number) => (x * Math.PI) / 180
  const dLat = r(b.lat - a.lat)
  const dLng = r(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}
