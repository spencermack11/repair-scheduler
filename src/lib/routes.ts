import type { RouteName } from '../types'

// The route list as of Oct 2026. Used until repair_routes is set up in Supabase, and to fill it the first time.
// After that, names are edited in the app under Settings > Routes.
export const DEFAULT_ROUTES: RouteName[] = [
  { route: 101, name: 'Sean Whaley' },
  { route: 201, name: 'Pat Adas' },
  { route: 202, name: 'Jamie Dittfach' },
  { route: 203, name: 'Keith Bragelman' },
  { route: 204, name: 'Clyde Marquette' },
  { route: 301, name: 'Jason Alvarez' },
  { route: 302, name: 'Charlie Notarino' },
  { route: 304, name: 'Peter Krause' },
  { route: 305, name: 'Jeff Mueller' },
  { route: 306, name: 'Fred Carey' },
  { route: 309, name: 'Jesse Leahy' },
  { route: 310, name: 'Bob Aguilera' },
  { route: 311, name: 'Sal Soto' },
  { route: 312, name: 'Thomas Schmidt' },
  { route: 401, name: 'Brad Toutant' },
  { route: 402, name: 'Tyler Adams' },
  { route: 501, name: 'Andy Krenik' },
  { route: 502, name: 'Dustin Lotton' },
  { route: 503, name: 'Dan Vannelli' },
  { route: 601, name: 'Mike Bonack' },
  { route: 701, name: 'John Yankowiak' },
  { route: 703, name: 'Chris Vant' },
  { route: 704, name: 'Neil Horn' },
  { route: 9970, name: 'Chase Levos' },
  { route: 9999, name: 'Matt Haller' },
]

// "Jeff Mueller" for a known route, "Route 305" for one with no name yet, "No route" when blank.
export function routeNamer(routes: RouteName[]) {
  const byNum = new Map(routes.filter(r => r.name.trim()).map(r => [r.route, r.name.trim()]))
  return {
    nameOf: (route: number | null | undefined) => (route === null || route === undefined ? null : byNum.get(route) ?? null),
    labelOf: (route: number | null | undefined) => (route === null || route === undefined ? 'No route' : byNum.get(route) ?? `Route ${route}`),
  }
}
