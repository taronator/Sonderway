import { db, type CachedRoute, type TravelMode } from './db'

/** A point on the map; [lng, lat] order matches the map library. */
export interface Spot {
  lat: number
  lng: number
  name?: string
}

/** How one hop between two stops is travelled. Short hops are walked whatever the trip's mode. */
export type LegMode = 'walk' | 'transit' | 'drive'

/** Hops shorter than this (as the crow flies) are walked, even on a transit or driving trip. */
export const WALK_LIMIT_M = 1000

export const LEG_ICON: Record<LegMode, string> = { walk: '🚶', transit: '🚇', drive: '🚗' }
export const LEG_LABEL: Record<LegMode, string> = { walk: 'Walk', transit: 'Transit', drive: 'Drive' }

/** Straight-line distance in meters. */
export function crowFlies(a: Spot, b: Spot): number {
  const R = 6_371_000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function legMode(a: Spot, b: Spot, tripMode: TravelMode = 'transit'): LegMode {
  if (tripMode === 'walk') return 'walk'
  return crowFlies(a, b) <= WALK_LIMIT_M ? 'walk' : tripMode
}

/**
 * Rough door-to-door figures that work with no connection. Streets add about a third to the
 * straight-line distance; transit adds ~10 minutes for walking to the station and waiting.
 */
export function estimateLeg(a: Spot, b: Spot, mode: LegMode): { distance: number; duration: number } {
  const straight = crowFlies(a, b)
  switch (mode) {
    case 'walk': {
      const distance = straight * 1.3
      return { distance, duration: distance / (4.5 / 3.6) }
    }
    case 'drive': {
      const distance = straight * 1.4
      return { distance, duration: distance / (25 / 3.6) + 5 * 60 }
    }
    case 'transit': {
      const distance = straight * 1.3
      return { distance, duration: distance / (24 / 3.6) + 10 * 60 }
    }
  }
}

/** Routing server profile for a mode. Transit has no free routing server, so it stays an estimate. */
const PROFILE: Partial<Record<LegMode, string>> = { walk: 'routed-foot', drive: 'routed-car' }

export function routeKey(mode: LegMode, a: Spot, b: Spot): string | null {
  const profile = PROFILE[mode]
  if (!profile) return null
  const p = (s: Spot) => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`
  return `${profile}:${p(a)};${p(b)}`
}

const inFlight = new Map<string, Promise<CachedRoute | null>>()

/**
 * Fetches the real street route for a hop from the FOSSGIS OSRM server (free, OpenStreetMap data,
 * no API key) and keeps it on the device, so the route and its time still show offline.
 */
export function fetchRoute(mode: LegMode, a: Spot, b: Spot): Promise<CachedRoute | null> {
  const key = routeKey(mode, a, b)
  if (!key) return Promise.resolve(null)
  const running = inFlight.get(key)
  if (running) return running
  const job = (async () => {
    const cached = await db.routes.get(key)
    if (cached) return cached
    const [profile, coords] = key.split(':')
    const url = `https://routing.openstreetmap.de/${profile}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 10_000)
    try {
      const res = await fetch(url, { signal: ctrl.signal })
      if (!res.ok) return null
      const data = (await res.json()) as {
        code: string
        routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[]
      }
      const route = data.code === 'Ok' ? data.routes?.[0] : undefined
      if (!route) return null
      const saved: CachedRoute = {
        key,
        distance: route.distance,
        duration: route.duration,
        coords: route.geometry.coordinates,
        savedAt: Date.now(),
      }
      await db.routes.put(saved)
      return saved
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  })()
  inFlight.set(key, job)
  void job.finally(() => inFlight.delete(key))
  return job
}

/** Fetches routes one at a time, so a long day doesn't flood the free server. */
export async function fetchRoutes(hops: { mode: LegMode; a: Spot; b: Spot }[]) {
  for (const h of hops) await fetchRoute(h.mode, h.a, h.b)
}

// ---------- Optimizing a day's order ----------

export interface OptimizeResult<T> {
  order: T[]
  /** Straight-line meters for the day before and after, for showing what's saved. */
  before: number
  after: number
}

/**
 * Reorders a day's stops to cut travel. The first pinned stop stays first (usually where you
 * start, like your hotel). The last stays last when `keepLast` is set (e.g. ending back at the
 * hotel). Stops with no map pin keep their place in the list.
 */
export function optimizeDay<T extends { id: string } & Partial<Spot>>(
  stops: T[],
  opts: { keepLast?: boolean } = {},
): OptimizeResult<T> {
  const pinned = stops.filter((s): s is T & Spot => typeof s.lat === 'number' && typeof s.lng === 'number')
  const before = pathLength(pinned)
  if (pinned.length < 3) return { order: stops, before, after: before }

  const fixedEnd = opts.keepLast ?? false
  const start = pinned[0]
  const end = fixedEnd ? pinned[pinned.length - 1] : null
  const middle = pinned.slice(1, fixedEnd ? -1 : undefined)

  // Nearest neighbour from the start…
  let route: (T & Spot)[] = [start]
  const left = [...middle]
  while (left.length) {
    const here = route[route.length - 1]
    let best = 0
    for (let i = 1; i < left.length; i++) if (crowFlies(here, left[i]) < crowFlies(here, left[best])) best = i
    route.push(left.splice(best, 1)[0])
  }
  if (end) route.push(end)

  // …then 2-opt: keep reversing stretches while that shortens the path. Endpoints never move.
  route = twoOpt(route, !!end)

  // Never return something longer than what the person already had.
  const after = pathLength(route)
  if (after >= before - 1) return { order: stops, before, after: before }

  // Put the reordered pinned stops back into the slots pinned stops held; unpinned stay put.
  const queue = [...route]
  const order = stops.map((s) => (typeof s.lat === 'number' && typeof s.lng === 'number' ? queue.shift()! : s))
  return { order, before, after }
}

function twoOpt<T extends Spot>(route: T[], fixedEnd: boolean): T[] {
  const r = [...route]
  const lastMovable = fixedEnd ? r.length - 2 : r.length - 1
  let improved = true
  let guard = 0
  while (improved && guard++ < 200) {
    improved = false
    for (let i = 1; i < lastMovable; i++) {
      for (let k = i + 1; k <= lastMovable; k++) {
        const a = r[i - 1]
        const b = r[i]
        const c = r[k]
        const d = r[k + 1] // undefined when k is the open end of the path
        const now = crowFlies(a, b) + (d ? crowFlies(c, d) : 0)
        const next = crowFlies(a, c) + (d ? crowFlies(b, d) : 0)
        if (next < now - 0.5) {
          r.splice(i, k - i + 1, ...r.slice(i, k + 1).reverse())
          improved = true
        }
      }
    }
  }
  return r
}

export function pathLength(spots: Spot[]): number {
  let total = 0
  for (let i = 1; i < spots.length; i++) total += crowFlies(spots[i - 1], spots[i])
  return total
}

// ---------- Opening directions in a map app ----------

/** Rough box around South Korea, where Naver Map and KakaoMap give the best directions. */
export function inKorea(s: Spot): boolean {
  return s.lat > 33 && s.lat < 38.7 && s.lng > 124.5 && s.lng < 131
}

export interface DirectionsLink {
  label: string
  href: string
}

const NAVER_MODE: Record<LegMode, string> = { walk: 'walk', transit: 'public', drive: 'car' }
const GOOGLE_MODE: Record<LegMode, string> = { walk: 'walking', transit: 'transit', drive: 'driving' }

/**
 * Links that open live directions for a hop. In Korea, Google Maps can't do walking or driving
 * directions, so Naver Map (app) and KakaoMap come first there.
 */
export function directionsLinks(a: Spot, b: Spot, mode: LegMode, isPhone: boolean): DirectionsLink[] {
  const links: DirectionsLink[] = []
  if (inKorea(a) && inKorea(b)) {
    if (isPhone) {
      // Naver expects %20 for spaces, not the + that URLSearchParams writes.
      const q = Object.entries({
        slat: a.lat,
        slng: a.lng,
        sname: a.name ?? 'Start',
        dlat: b.lat,
        dlng: b.lng,
        dname: b.name ?? 'Destination',
        appname: 'app.sonderway',
      })
        .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
        .join('&')
      links.push({ label: 'Naver Map', href: `nmap://route/${NAVER_MODE[mode]}?${q}` })
    }
    links.push({
      label: 'KakaoMap',
      href: `https://map.kakao.com/link/to/${encodeURIComponent((b.name ?? 'Destination').replace(/,/g, ' '))},${b.lat},${b.lng}`,
    })
  }
  const g = new URLSearchParams({
    api: '1',
    origin: `${a.lat},${a.lng}`,
    destination: `${b.lat},${b.lng}`,
    travelmode: GOOGLE_MODE[mode],
  })
  links.push({ label: 'Google Maps', href: `https://www.google.com/maps/dir/?${g}` })
  return links
}

// ---------- Formatting ----------

export function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

export function formatDistance(meters: number): string {
  if (meters < 950) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`
}
