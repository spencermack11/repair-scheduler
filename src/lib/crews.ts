import type { CrewCell, Person } from '../types'

// Who works with whom. Crews are two people. Pairs you set by hand ("w/ …" on the schedule) win; then people who work
// the same jobs together on the crew grid; then, for anyone left, the crew grid's order within their section.
// overrides: personId -> partnerId, or '' for "no crewmate".
export function computePartners(people: Person[], overrides: Record<string, string>, cells: CrewCell[] = []): Map<string, Person> {
  const byId = new Map(people.map(p => [p.id, p]))
  const out = new Map<string, Person>()
  const fixed = new Set<string>()
  for (const [a, b] of Object.entries(overrides)) {
    if (!byId.has(a)) continue
    fixed.add(a)
    const mate = b ? byId.get(b) : undefined
    if (mate && mate.id !== a) { out.set(a, mate); fixed.add(mate.id) }
  }
  // keep hand-set pairs two-way
  for (const [a, mate] of [...out]) if (!out.has(mate.id)) out.set(mate.id, byId.get(a)!)

  // 1) Who actually works together: people booked on the same job in the same week on the crew grid.
  //    The pair with the most shared job-weeks is a crew (at least 2 shared weeks to count).
  const onJob = new Map<string, string[]>() // "job|week" -> people
  for (const c of cells) {
    if (c.kind !== 'job' || !c.job_id || !byId.has(c.person_id) || fixed.has(c.person_id)) continue
    const k = `${c.job_id}|${c.week_start}`
    let a = onJob.get(k); if (!a) onJob.set(k, (a = [])); a.push(c.person_id)
  }
  const together = new Map<string, number>() // "a|b" (a < b) -> shared job-weeks
  for (const ids of onJob.values()) {
    if (ids.length < 2 || ids.length > 4) continue // a big job with many people says little about pairs
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`
      together.set(k, (together.get(k) ?? 0) + 1)
    }
  }
  for (const [k, n] of [...together].sort((x, y) => y[1] - x[1])) {
    if (n < 2) break
    const [a, b] = k.split('|')
    if (out.has(a) || out.has(b)) continue
    out.set(a, byId.get(b)!); out.set(b, byId.get(a)!)
  }

  // 2) Anyone still without a crewmate: pair in the crew grid's order within their section (1st with 2nd, …).
  const byGroup = new Map<string, Person[]>()
  for (const p of people) { let g = byGroup.get(p.group_id); if (!g) byGroup.set(p.group_id, (g = [])); g.push(p) }
  for (const members of byGroup.values()) {
    const free = members.filter(p => !fixed.has(p.id) && !out.has(p.id)).sort((a, b) => a.sort - b.sort)
    for (let i = 0; i + 1 < free.length; i += 2) { out.set(free[i].id, free[i + 1]); out.set(free[i + 1].id, free[i]) }
  }
  return out
}

// A new set of overrides after pairing a with b (or giving a no crewmate when b is null). Old partners are let go.
export function withPair(overrides: Record<string, string>, current: Map<string, Person>, a: string, b: string | null): Record<string, string> {
  const next = { ...overrides }
  const release = (id: string) => { const old = current.get(id); if (old) next[old.id] = '' }
  release(a)
  if (b) { release(b); next[a] = b; next[b] = a } else next[a] = ''
  return next
}
