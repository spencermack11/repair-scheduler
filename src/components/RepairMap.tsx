/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from 'react'
import { BILLING_LABEL, billingOf, isDone, isReady, ownerOf, scopeTip, type Billing } from '../lib/calc'
import { NO_REP_COLOR, textOn } from '../lib/colors'
import { addDays, monD } from '../lib/dates'
import { useDerived } from '../derived'
import { inPreview, loadPlaces, savePlace, useStore } from '../store'
import type { RepairJob } from '../types'
import { normTown } from '../lib/importer'
import { geocode, placeKey, readLocal, titleCase, writeLocal, type LatLng } from '../lib/places'

// Map: where the open repairs are, one bubble per town (the number is how many repairs).
// Same map as the elevator scheduler's Report: Leaflet + OpenStreetMap, towns looked up once with OpenStreetMap's
// search and remembered in the shared place_cache table (and this browser), so the elevator map's towns are reused.

const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/'
function loadLeaflet(): Promise<any> {
  const w = window as any
  if (w.L) return Promise.resolve(w.L)
  if (w.__leafletLoading) return w.__leafletLoading as Promise<any>
  w.__leafletLoading = new Promise((resolve, reject) => {
    const css = document.createElement('link')
    css.rel = 'stylesheet'
    css.href = LEAFLET + 'leaflet.min.css'
    document.head.appendChild(css)
    const s = document.createElement('script')
    s.src = LEAFLET + 'leaflet.min.js'
    s.onload = () => resolve((window as any).L)
    s.onerror = () => { w.__leafletLoading = null; reject(new Error('Could not load the map library.')) }
    document.head.appendChild(s)
  })
  return w.__leafletLoading as Promise<any>
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
const title = titleCase

type Who = 'all' | 'crew' | 'route'
type When = 'any' | 'week' | 'unscheduled'
type ColorBy = 'rep' | 'route' | 'ready' | 'owner' | 'type'
interface Place { key: string; city: string; st: string; items: RepairJob[] }

const READY_COLOR = { yes: '#059669', no: '#d97706' }
const OWNER_COLOR = { crew: '#2563eb', route: '#7c3aed' }
const TYPE_COLOR: Record<Billing, string> = { quoted: '#0f766e', tm: '#ca8a04', fm: '#64748b' }
// One color per route mechanic. Routes keep their color whatever the filters (it follows the route list's order).
const ROUTE_PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324', '#469990', '#800000',
  '#bfef45', '#000075', '#fabed4', '#808000', '#ffd8b1', '#dcbeff', '#aaffc3', '#ffe119', '#a9a9a9', '#1d4ed8', '#be185d', '#065f46',
  '#7c2d12', '#4c1d95', '#0e7490', '#b45309', '#166534', '#9f1239', '#334155', '#a3e635']
const NO_ROUTE_COLOR = '#ffffff'

export default function RepairMap({ onOpen }: { onOpen: (id: string) => void }) {
  const repairs = useStore(s => s.repairs)
  const routeList = useStore(s => s.routes)
  const d = useDerived()
  const [who, setWho] = useState<Who>('all')
  const [when, setWhen] = useState<When>('any')
  const [readiness, setReadiness] = useState<'all' | 'ready' | 'notready'>('all')
  const [hotOnly, setHotOnly] = useState(false)
  const [type, setType] = useState<'' | Billing>('')
  const [route, setRoute] = useState('')
  const [colorBy, setColorBy] = useState<ColorBy>(() => { try { return (localStorage.getItem('repair-map-color') as ColorBy) || 'rep' } catch { return 'rep' } })
  const pickColor = (c: ColorBy) => { setColorBy(c); try { localStorage.setItem('repair-map-color', c) } catch { /* storage off */ } }

  const weekEnd = addDays(d.thisMonday, 6)
  const scheduledThisWeek = (r: RepairJob) => (d.byRepair.get(r.id) ?? []).some(v => v.day >= d.thisMonday && v.day <= weekEnd)
  const scheduledAhead = (r: RepairJob) => (d.byRepair.get(r.id) ?? []).some(v => v.day >= d.todayStr)

  const shown = useMemo(() => repairs.filter(r =>
    !isDone(r) && !r.hidden && r.in_latest_import &&
    (who === 'all' || ownerOf(r) === who) &&
    (when === 'any' || (when === 'week' ? scheduledThisWeek(r) : !scheduledAhead(r))) &&
    (readiness === 'all' || isReady(r) === (readiness === 'ready')) &&
    (!hotOnly || r.priority) && (!type || billingOf(r) === type) &&
    (!route || String(r.route) === route),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [repairs, d, who, when, readiness, hotOnly, type, route])

  const { places, missing } = useMemo(() => {
    const m = new Map<string, Place>()
    const miss: RepairJob[] = []
    for (const r of shown) {
      if (!r.town || !r.state) { miss.push(r); continue }
      const key = placeKey(r.town, r.state)
      let p = m.get(key)
      if (!p) m.set(key, (p = { key, city: title(normTown(r.town)), st: r.state, items: [] }))
      p.items.push(r)
    }
    const list = [...m.values()].sort((a, b) => b.items.length - a.items.length || a.city.localeCompare(b.city))
    for (const p of list) p.items.sort((a, b) => Number(b.priority) - Number(a.priority) || b.est_hours - a.est_hours)
    return { places: list, missing: miss }
  }, [shown])

  // what color a repair gets, and the legend for it
  const routeColor = useMemo(() => {
    const all = [...new Set([...repairs.map(r => r.route), ...routeList.map(x => x.route)].filter((x): x is number => x !== null))].sort((a, b) => a - b)
    return new Map(all.map((n, i) => [n, ROUTE_PALETTE[i % ROUTE_PALETTE.length]]))
  }, [repairs, routeList])
  const colorOf = (r: RepairJob): string => {
    if (colorBy === 'ready') return isReady(r) ? READY_COLOR.yes : READY_COLOR.no
    if (colorBy === 'owner') return OWNER_COLOR[ownerOf(r)]
    if (colorBy === 'type') return TYPE_COLOR[billingOf(r)]
    if (colorBy === 'route') return r.route === null ? NO_ROUTE_COLOR : routeColor.get(r.route) ?? NO_ROUTE_COLOR
    return d.repOf(r.sales_rep)?.color ?? NO_REP_COLOR
  }
  const legend = useMemo(() => {
    if (colorBy === 'ready') return [{ name: 'Ready', color: READY_COLOR.yes }, { name: 'Not ready', color: READY_COLOR.no }]
    if (colorBy === 'owner') return [{ name: 'Crew repairs', color: OWNER_COLOR.crew }, { name: 'Route repairs', color: OWNER_COLOR.route }]
    if (colorBy === 'type') return (['quoted', 'tm', 'fm'] as const).map(k => ({ name: BILLING_LABEL[k], color: TYPE_COLOR[k] }))
    if (colorBy === 'route') {
      const used = [...new Set(shown.map(r => r.route))].sort((a, b) => (a ?? 1e9) - (b ?? 1e9))
      return used.map(n => ({ name: n === null ? 'No route' : d.routeName(n) ? `${d.routeName(n)} (${n})` : `Route ${n}`, color: n === null ? NO_ROUTE_COLOR : routeColor.get(n) ?? NO_ROUTE_COLOR }))
    }
    const seen = new Map<string, string>()
    for (const r of shown) { const m = d.repOf(r.sales_rep); seen.set(m?.name ?? 'No rep', m?.color ?? NO_REP_COLOR) }
    return [...seen].map(([name, color]) => ({ name, color })).sort((a, b) => a.name.localeCompare(b.name))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorBy, shown, d, routeColor])

  // ---- where each town is ----
  const [coords, setCoords] = useState<Record<string, LatLng | null>>({})
  const [cacheReady, setCacheReady] = useState(false)
  const [lookup, setLookup] = useState<{ done: number; total: number } | null>(null)
  const [notFound, setNotFound] = useState<string[]>([])
  const [lookupError, setLookupError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void loadPlaces().then(shared => { if (alive) { setCoords({ ...readLocal(), ...shared }); setCacheReady(true) } })
    return () => { alive = false }
  }, [])
  const placesRef = useRef(places)
  placesRef.current = places
  const wanted = places.map(p => p.key).join('~')
  useEffect(() => {
    if (!cacheReady || inPreview) return
    let alive = true
    ;(async () => {
      const todo = placesRef.current.filter(p => coords[p.key] === undefined)
      if (!todo.length) return
      setLookup({ done: 0, total: todo.length })
      const local = readLocal()
      for (let i = 0; i < todo.length; i++) {
        const p = todo[i]
        if (!alive) return
        try {
          const found = await geocode(p.city, p.st)
          if (!alive) return
          if (found) {
            local[p.key] = found
            writeLocal(local)
            void savePlace(p.key, found.lat, found.lng)
            setCoords(c => ({ ...c, [p.key]: found }))
          } else {
            setCoords(c => ({ ...c, [p.key]: null }))
            setNotFound(n => [...n, `${p.city}, ${p.st}`])
          }
        } catch {
          setLookupError('The town lookup is not answering right now. Open the map again in a minute.')
          break
        }
        setLookup({ done: i + 1, total: todo.length })
        if (i < todo.length - 1) await new Promise(r => setTimeout(r, 1100)) // OpenStreetMap allows one lookup a second
      }
      if (alive) setLookup(null)
    })()
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheReady, wanted])

  // ---- the map ----
  const mapEl = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>(null)
  const layerRef = useRef<any>(null)
  const markers = useRef<Record<string, any>>({})
  const touched = useRef(false)
  const [mapError, setMapError] = useState<string | null>(inPreview ? 'The map itself only shows in the installed app (this preview can\'t load map tiles). The list works here.' : null)
  const [mapReady, setMapReady] = useState(false)
  const openRef = useRef(onOpen)
  openRef.current = onOpen

  useEffect(() => {
    if (inPreview) return
    let alive = true
    loadLeaflet().then(L => {
      if (!alive || !mapEl.current || mapRef.current) return
      const map = L.map(mapEl.current, { zoomControl: true }).setView([45.0, -93.5], 6)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map)
      layerRef.current = L.layerGroup().addTo(map)
      mapRef.current = map
      const el = mapEl.current
      const mark = () => { touched.current = true }
      el.addEventListener('pointerdown', mark)
      el.addEventListener('wheel', mark, { passive: true })
      // "Open" links inside popups open the repair's details
      el.addEventListener('click', (e: MouseEvent) => {
        const a = (e.target as HTMLElement).closest('[data-repair]') as HTMLElement | null
        if (a) { e.preventDefault(); openRef.current(a.dataset.repair!) }
      })
      setTimeout(() => map.invalidateSize(), 150)
      setMapReady(true)
    }).catch(() => alive && setMapError('The map could not load. It needs internet access to cdnjs.cloudflare.com and openstreetmap.org. The list still works.'))
    return () => {
      alive = false
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; layerRef.current = null }
    }
  }, [])

  useEffect(() => {
    const L = (window as any).L
    if (!mapReady || !L || !mapRef.current || !layerRef.current) return
    layerRef.current.clearLayers()
    markers.current = {}
    const pts: [number, number][] = []
    for (const p of places) {
      const c = coords[p.key]
      if (!c) continue
      pts.push([c.lat, c.lng])
      const n = p.items.length
      const tally = new Map<string, number>()
      for (const r of p.items) { const col = colorOf(r); tally.set(col, (tally.get(col) ?? 0) + 1) }
      let bg: string
      let fg = '#fff'
      let shadow = '0 0 2px rgba(0,0,0,.7)'
      if (tally.size === 1) { bg = [...tally.keys()][0]; fg = textOn(bg); shadow = 'none' }
      else {
        let at = 0
        bg = 'conic-gradient(' + [...tally].map(([col, k]) => { const from = at; at += (k / n) * 100; return `${col} ${from.toFixed(1)}% ${at.toFixed(1)}%` }).join(',') + ')'
      }
      const size = Math.min(46, 26 + Math.sqrt(n) * 4)
      const hot = p.items.some(r => r.priority)
      const icon = L.divIcon({
        className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2 + 2],
        html: `<div style="position:relative;width:${size}px;height:${size}px;border-radius:50%;background:${bg};color:${fg};text-shadow:${shadow};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font:600 13px system-ui,sans-serif">${n}${hot ? '<span style="position:absolute;top:-9px;right:-9px;font-size:14px;text-shadow:none">🔥</span>' : ''}</div>`,
      })
      const hrs = Math.round(p.items.reduce((s, r) => s + r.est_hours, 0) * 10) / 10
      const rows = p.items.slice(0, 15).map(r => {
        const hours = r.est_hours > 0 ? `${r.est_hours}h` : billingOf(r) === 'tm' ? 'T&M' : 'FM'
        const owner = ownerOf(r) === 'route' ? `Route: ${d.routeLabel(r.route)}` : 'Crew'
        const sched = (d.byRepair.get(r.id) ?? []).find(v => v.day >= d.todayStr)
        const bits = [hours, isReady(r) ? 'Ready' : 'Not ready', owner, sched ? `Scheduled ${monD(sched.day)}` : ''].filter(Boolean).map(esc).join(' · ')
        return `<div style="margin:6px 0"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${colorOf(r)};margin-right:4px"></span><b>${r.priority ? '🔥 ' : ''}${esc(r.building)}</b> <a href="#" data-repair="${r.id}" style="color:#0369a1">Open</a><br><span title="${esc(scopeTip(r))}">${esc(r.work_type || '—')}</span><br><span style="color:#57534e">${bits}</span></div>`
      }).join('')
      const more = n > 15 ? `<div style="color:#57534e">+ ${n - 15} more in the list</div>` : ''
      markers.current[p.key] = L.marker([c.lat, c.lng], { icon, title: `${p.city}, ${p.st}` })
        .bindPopup(`<div style="max-width:280px;max-height:320px;overflow:auto;font:13px system-ui,sans-serif"><b style="font-size:14px">${esc(p.city)}, ${esc(p.st)}</b> · ${n} ${n === 1 ? 'repair' : 'repairs'} · ${hrs}h${rows}${more}</div>`)
        .addTo(layerRef.current)
    }
    if (pts.length && !touched.current) mapRef.current.fitBounds(pts, { padding: [40, 40], maxZoom: 9 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, places, coords, colorBy, d])

  const goTo = (p: Place) => {
    const c = coords[p.key]
    const m = markers.current[p.key]
    if (!c || !m || !mapRef.current) return
    touched.current = true
    mapRef.current.setView([c.lat, c.lng], Math.max(mapRef.current.getZoom(), 10))
    m.openPopup()
  }

  const routes = useMemo(() => [...new Set(repairs.filter(r => !isDone(r) && r.route !== null).map(r => r.route!))].sort((a, b) => d.routeLabel(a).localeCompare(d.routeLabel(b))), [repairs, d])
  const sel = 'rounded border border-stone-300 bg-white px-1.5 py-1'
  const chip = (on: boolean) => `rounded-full border px-2 py-0.5 text-xs ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`
  const total = shown.length - missing.length
  const totalHrs = Math.round(shown.reduce((s, r) => s + r.est_hours, 0) * 10) / 10

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-300 bg-white px-3 py-2 text-sm">
        <select value={who} onChange={e => setWho(e.target.value as Who)} className={sel} aria-label="Whose repairs">
          <option value="all">Crew and route repairs</option>
          <option value="crew">Crew repairs</option>
          <option value="route">Route repairs</option>
        </select>
        <select value={when} onChange={e => setWhen(e.target.value as When)} className={sel} aria-label="Scheduled">
          <option value="any">Scheduled or not</option>
          <option value="week">On this week's schedule</option>
          <option value="unscheduled">Not scheduled yet</option>
        </select>
        <select value={type} onChange={e => setType(e.target.value as '' | Billing)} className={sel} aria-label="Type">
          <option value="">Any type</option>
          <option value="quoted">Booked</option>
          <option value="tm">Time & material</option>
          <option value="fm">Full maintenance</option>
        </select>
        <select value={route} onChange={e => setRoute(e.target.value)} className={sel} aria-label="Route">
          <option value="">All routes</option>
          {routes.map(n => <option key={n} value={n}>{d.routeName(n) ? `${d.routeName(n)} (${n})` : `Route ${n}`}</option>)}
        </select>
        <div className="flex items-center gap-1">
          {([['all', 'All'], ['ready', 'Ready'], ['notready', 'Not ready']] as const).map(([k, t]) => (
            <button key={k} aria-pressed={readiness === k} onClick={() => setReadiness(k)} className={chip(readiness === k)}>{t}</button>
          ))}
          <button aria-pressed={hotOnly} onClick={() => setHotOnly(v => !v)} className={chip(hotOnly)}>🔥 Hot</button>
        </div>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-stone-600">Color by
          <select value={colorBy} onChange={e => pickColor(e.target.value as ColorBy)} className={sel}>
            <option value="rep">Sales rep</option>
            <option value="route">Route mechanic</option>
            <option value="ready">Ready / not ready</option>
            <option value="owner">Crew / route</option>
            <option value="type">Type</option>
          </select>
        </label>
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative isolate z-0 min-h-[45vh] flex-1 bg-stone-200">{/* isolate: keeps the map's own layers from covering the repair details panel */}
          <div ref={mapEl} className="absolute inset-0" />
          {mapError && <div className="absolute inset-x-4 top-4 z-[500] rounded bg-amber-50 p-3 text-sm text-amber-900 shadow">{mapError}</div>}
          {!mapError && !places.length && <div className="absolute inset-x-4 top-4 z-[500] rounded bg-white/95 p-3 text-sm shadow">No repairs match these filters.</div>}
        </div>

        <aside className="max-h-[40vh] w-full shrink-0 overflow-auto border-t border-stone-300 bg-white p-3 text-sm md:max-h-none md:w-80 md:border-l md:border-t-0">
          <div className="font-semibold">{total} {total === 1 ? 'repair' : 'repairs'} in {places.length} {places.length === 1 ? 'town' : 'towns'} <span className="font-normal text-stone-600">· {totalHrs}h</span></div>
          {lookup && <div role="status" className="mt-1 rounded bg-sky-50 px-2 py-1 text-xs text-sky-900">Finding towns: {lookup.done} of {lookup.total}. This only happens once per town.</div>}
          {lookupError && <div className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{lookupError}</div>}
          {notFound.length > 0 && <div className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Could not find: {notFound.join('; ')}.</div>}

          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Colors">
            {legend.map(m => (
              <span key={m.name} className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full border border-stone-400" style={{ background: m.color }} />{m.name}</span>
            ))}
          </div>

          <ul className="mt-3 space-y-2">
            {places.map(p => (
              <li key={p.key}>
                <button className="flex w-full items-baseline gap-1 rounded px-1 py-0.5 text-left font-medium hover:bg-stone-100 disabled:opacity-60" disabled={!coords[p.key]} onClick={() => goTo(p)}
                  title={coords[p.key] ? 'Show on the map' : coords[p.key] === null ? 'Town not found' : 'Finding this town…'}>
                  📍 {p.city}, {p.st} <span className="font-normal text-stone-600">({p.items.length} · {Math.round(p.items.reduce((s, r) => s + r.est_hours, 0) * 10) / 10}h)</span>
                </button>
                <ul className="ml-5 text-xs text-stone-700">
                  {p.items.map(r => (
                    <li key={r.id}>
                      <button className="flex w-full items-center gap-1 truncate text-left hover:underline" onClick={() => onOpen(r.id)} title={`${r.building}\n${scopeTip(r)}`}>
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-stone-400" style={{ background: colorOf(r) }} />
                        <span className="truncate">{r.priority && '🔥 '}<b>{r.building}</b> {r.est_hours > 0 ? `${r.est_hours}h` : billingOf(r) === 'tm' ? 'T&M' : 'FM'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          {missing.length > 0 && (
            <div className="mt-4">
              <div className="font-semibold">No town ({missing.length})</div>
              <ul className="mt-1 space-y-0.5 text-xs">
                {missing.map(r => <li key={r.id}><button className="truncate text-left hover:underline" onClick={() => onOpen(r.id)}><b>{r.building}</b></button></li>)}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
