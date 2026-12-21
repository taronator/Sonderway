import type { ItemKind } from './db'

/** A real-world place picked from search, ready to pin on the map. */
export interface Place {
  name: string
  /** Street, city, country (whatever is known), for showing under the name. */
  address: string
  lat: number
  lng: number
  /** Best guess at the stop type, e.g. a cafe → food. */
  kind?: ItemKind
}

/** [lng, lat] */
export type LngLat = [number, number]

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: {
    name?: string
    street?: string
    housenumber?: string
    city?: string
    county?: string
    state?: string
    country?: string
    osm_key?: string
    osm_value?: string
  }
}

const KIND_BY_OSM_VALUE: Record<string, ItemKind> = {
  restaurant: 'food', cafe: 'food', bar: 'food', pub: 'food', fast_food: 'food',
  bakery: 'food', pastry: 'food', ice_cream: 'food', food_court: 'food', biergarten: 'food',
  hotel: 'stay', hostel: 'stay', guest_house: 'stay', motel: 'stay', apartment: 'stay', camp_site: 'stay',
  station: 'transport', aerodrome: 'transport', bus_station: 'transport', ferry_terminal: 'transport',
  halt: 'transport', subway_entrance: 'transport',
  museum: 'activity', theme_park: 'activity', zoo: 'activity', aquarium: 'activity', theatre: 'activity',
  cinema: 'activity', gallery: 'activity',
}

/**
 * Searches real places with Photon (photon.komoot.io), a free OpenStreetMap search
 * that needs no API key. `near` biases results toward the trip's area.
 */
export async function searchPlaces(
  query: string,
  opts: { near?: LngLat; limit?: number; signal?: AbortSignal } = {},
): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, limit: String(opts.limit ?? 6) })
  if (opts.near) {
    params.set('lon', opts.near[0].toFixed(4))
    params.set('lat', opts.near[1].toFixed(4))
  }
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: opts.signal })
  if (!res.ok) throw new Error(`Place search failed (${res.status})`)
  const data = (await res.json()) as { features: PhotonFeature[] }

  const seen = new Set<string>()
  const places: Place[] = []
  for (const f of data.features) {
    const p = f.properties
    const street = [p.street, p.housenumber].filter(Boolean).join(' ')
    const name = p.name || street || p.city || p.country
    if (!name) continue
    const parts = [street, p.city ?? p.county, p.city ? undefined : p.state, p.country]
    const address = [...new Set(parts.filter((x): x is string => !!x && x !== name))].join(', ')
    const key = `${name}|${address}`
    if (seen.has(key)) continue
    seen.add(key)
    const [lng, lat] = f.geometry.coordinates
    places.push({ name, address, lat, lng, kind: p.osm_value ? KIND_BY_OSM_VALUE[p.osm_value] : undefined })
  }
  return places
}
