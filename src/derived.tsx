import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { indexVisits, progressOf, type Progress } from './lib/calc'
import { repMatcher } from './lib/colors'
import { mondayOf, today } from './lib/dates'
import { routeNamer } from './lib/routes'
import { computePartners } from './lib/crews'
import { useStore } from './store'
import type { CrewCell, CrewJob, Manager, Person, RepairJob, Visit } from './types'

// Lookups every screen needs, worked out once per change instead of in every component.
export interface Derived {
  todayStr: string
  thisMonday: string
  repairById: Map<string, RepairJob>
  personById: Map<string, Person>
  byRepair: Map<string, Visit[]>
  byCell: Map<string, Visit[]>
  progress: Map<string, Progress>
  repOf: (rep: string | null | undefined) => Manager | null
  routeName: (route: number | null | undefined) => string | null // the route's mechanic, if named
  routeLabel: (route: number | null | undefined) => string // name, else "Route 305", else "No route"
  crewWeek: (personId: string, monday: string) => CrewCell | undefined
  partnerOf: (personId: string) => Person | null // crewmate: paired in order within a crew section, or set by hand
  partners: Map<string, Person>
  crewJobById: Map<string, CrewJob>
  isOff: (personId: string, day: string) => boolean // a single vacation day
}

const Ctx = createContext<Derived | null>(null)

export function DerivedProvider({ children }: { children: ReactNode }) {
  const repairs = useStore(s => s.repairs)
  const visits = useStore(s => s.visits)
  const people = useStore(s => s.people)
  const managers = useStore(s => s.managers)
  const crewCells = useStore(s => s.crewCells)
  const crewJobs = useStore(s => s.crewJobs)
  const routes = useStore(s => s.routes)
  const daysOff = useStore(s => s.daysOff)
  const partnerOverrides = useStore(s => s.settings.partners)
  const todayStr = today()

  const value = useMemo<Derived>(() => {
    const { byRepair, byCell } = indexVisits(visits)
    const progress = new Map(repairs.map(r => [r.id, progressOf(r, byRepair.get(r.id), todayStr)]))
    const namer = routeNamer(routes)
    const partner = computePartners(people, partnerOverrides, crewCells)
    const off = new Set(daysOff.map(o => `${o.person_id}|${o.day}`))
    const crew = new Map(crewCells.map(c => [`${c.person_id}|${c.week_start}`, c]))
    return {
      todayStr, thisMonday: mondayOf(todayStr),
      repairById: new Map(repairs.map(r => [r.id, r])),
      personById: new Map(people.map(p => [p.id, p])),
      byRepair, byCell, progress,
      repOf: repMatcher(managers),
      routeName: namer.nameOf,
      routeLabel: namer.labelOf,
      crewWeek: (pid, mon) => crew.get(`${pid}|${mon}`),
      partnerOf: pid => partner.get(pid) ?? null,
      partners: partner,
      crewJobById: new Map(crewJobs.map(j => [j.id, j])),
      isOff: (pid, day) => off.has(`${pid}|${day}`),
    }
  }, [repairs, visits, people, managers, crewCells, crewJobs, routes, partnerOverrides, daysOff, todayStr])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDerived(): Derived {
  const v = useContext(Ctx)
  if (!v) throw new Error('useDerived outside DerivedProvider')
  return v
}
