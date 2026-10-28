import type { Person } from '../types'

// Who works with whom. Crews are two people. On the crew grid a section (e.g. "Mod") lists its pairs one after another,
// so by default people are paired in order within their section: 1st with 2nd, 3rd with 4th, and so on
// (an odd one out has no crewmate). Pairs you set by hand (Settings → crewmates, or "w/ …" on the schedule) win.
// overrides: personId -> partnerId, or '' for "no crewmate".
export function computePartners(people: Person[], overrides: Record<string, string>): Map<string, Person> {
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

  const byGroup = new Map<string, Person[]>()
  for (const p of people) { let g = byGroup.get(p.group_id); if (!g) byGroup.set(p.group_id, (g = [])); g.push(p) }
  for (const members of byGroup.values()) {
    const free = members.filter(p => !fixed.has(p.id)).sort((a, b) => a.sort - b.sort)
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
