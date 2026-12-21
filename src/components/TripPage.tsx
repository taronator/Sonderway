import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { exportTrips } from '../backup'
import {
  db,
  hasPin,
  remapDay,
  setTravelMode,
  sortItems,
  updateTrip,
  type CachedRoute,
  type Item,
  type NewTrip,
  type Trip,
  type TravelMode,
} from '../db'
import { formatDay, formatRange, listDays } from '../dates'
import { searchPlaces, type LngLat } from '../geocode'
import { dayColor, IDEAS_COLOR } from '../mapColors'
import { estimateLeg, fetchRoutes, legMode, routeKey, type LegMode, type Spot } from '../routing'
import { useOnline } from '../useOnline'
import { DaySection, type Leg, type PinLabels } from './DaySection'
import type { DayOption } from './ItemForm'
import { SaveMapOffline } from './SaveMapOffline'
import type { MapPoint, MapRoute } from './TripMap'
import { TripForm } from './TripForm'

// The map library is large, so it only loads when a trip is opened.
const TripMap = lazy(() => import('./TripMap'))

interface Section {
  day: string
  heading: string
  subheading: string
  color: string
  items: Item[]
}

/** One hop between two pinned stops on the same day. */
interface Hop {
  /** The stop the hop arrives at; the leg is shown just above it. */
  toId: string
  a: Spot
  b: Spot
  mode: LegMode
  key: string | null
  color: string
}

const MODES: { value: TravelMode; label: string }[] = [
  { value: 'transit', label: '🚇 Transit' },
  { value: 'walk', label: '🚶 Walk' },
  { value: 'drive', label: '🚗 Drive' },
]

export function TripPage({ id }: { id: string }) {
  const [editing, setEditing] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showMap, setShowMap] = useState(true)
  const online = useOnline()

  // null = no such trip; undefined = still loading.
  const trip = useLiveQuery(async () => (await db.trips.get(id)) ?? null, [id])
  const items = useLiveQuery(() => db.items.where('tripId').equals(id).toArray(), [id])

  useDestinationCenter(trip ?? undefined, online)

  const plan = useMemo(() => (trip && items ? buildPlan(trip, items) : null), [trip, items])

  // Street routes already on the device, keyed like routeKey().
  const routeKeys = useMemo(() => plan?.hops.map((h) => h.key).filter((k): k is string => !!k) ?? [], [plan])
  const cached = useLiveQuery(
    async () => {
      const found = await db.routes.bulkGet(routeKeys)
      return new Map(found.filter((r): r is CachedRoute => !!r).map((r) => [r.key, r]))
    },
    [routeKeys.join('|')],
  )

  // While online, look up street routes we don't have yet (kept for offline afterwards).
  const missing = plan && cached ? plan.hops.filter((h) => h.key && !cached.has(h.key)) : []
  const missingKey = missing.map((h) => h.key).join('|')
  useEffect(() => {
    if (!online || !missingKey) return
    void fetchRoutes(missing)
    // missingKey captures exactly when there's something new to fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, missingKey])

  const { legs, routes } = useMemo(() => buildLegs(plan?.hops ?? [], cached), [plan, cached])

  if (trip === null) {
    return (
      <div className="empty" style={{ marginTop: 32 }}>
        <p>This trip isn't on this device.</p>
        <p className="muted">
          It may have been deleted. <a href="#/">Back to your trips</a>
        </p>
      </div>
    )
  }
  if (!trip || !items || !plan) return null

  const { days, sections, dayOptions, pins, points } = plan
  const mode: TravelMode = trip.travelMode ?? 'transit'
  // Bias place search toward what's already on the map, else the destination.
  const near: LngLat | undefined = points.length ? [points[0].lng, points[0].lat] : trip.center

  /** Warns when new dates would push planned stops off their day and into Ideas. */
  function datesNote(next: NewTrip): string | null {
    const nextDays = listDays(next.startDate, next.endDate)
    const bumped = items!.filter((i) => days.includes(i.day) && !remapDay(i.day, days, nextDays)).length
    if (!bumped) return null
    return `${bumped === 1 ? '1 stop is' : `${bumped} stops are`} on days this trip will no longer have, so ${
      bumped === 1 ? 'it' : 'they'
    } will move to Ideas.`
  }

  return (
    <div className={`trip-layout${showMap ? '' : ' map-hidden'}`}>
      <div className="plan-head">
        <nav className="crumbs">
          <a href="#/">← All trips</a>
        </nav>
        {editing ? (
          <div className="trip-head">
            <TripForm
              heading="Edit trip"
              initial={{ name: trip.name, destination: trip.destination, startDate: trip.startDate, endDate: trip.endDate }}
              submitLabel="Save changes"
              note={datesNote}
              onSubmit={async (next) => {
                await updateTrip(trip, next)
                setEditing(false)
              }}
              onCancel={() => setEditing(false)}
            />
            {days.length > 0 && (
              <p className="muted small-print">
                Changing the dates keeps each stop on its day number, so Day 1 plans stay on Day 1.
              </p>
            )}
          </div>
        ) : (
          <section className="trip-head">
            <div className="trip-title">
              <h1>{trip.name}</h1>
              <button className="ghost small" onClick={() => setEditing(true)}>
                Edit trip
              </button>
            </div>
            <p className="muted">
              {[trip.destination, formatRange(trip.startDate, trip.endDate)].filter(Boolean).join(' · ')}
            </p>
            <div className="trip-tools">
              <div className="modes" role="radiogroup" aria-label="Getting between stops">
                <span className="muted">Longer hops by</span>
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={mode === m.value}
                    className={`chip ${mode === m.value ? 'on' : ''}`}
                    onClick={() => void setTravelMode(trip.id, m.value)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="tool-row">
                <button className="ghost small map-toggle" onClick={() => setShowMap((s) => !s)}>
                  {showMap ? 'Hide map' : 'Show map'}
                </button>
                <SaveMapOffline points={points} center={trip.center} online={online} />
                <button className="ghost small" onClick={() => void exportTrips([trip.id])}>
                  Export trip
                </button>
              </div>
            </div>
          </section>
        )}
      </div>

      <aside className="map-col" aria-label="Trip map">
        <Suspense fallback={<div className="map-box map-loading">Loading map…</div>}>
          <TripMap points={points} routes={routes} selectedId={selectedId} onSelect={setSelectedId} center={trip.center} />
        </Suspense>
      </aside>

      <div className="plan-days">
        {days.length === 0 && (
          <p className="hint">Add start and end dates to this trip to plan it day by day. Until then, collect ideas below.</p>
        )}
        {sections.map((s) => (
          <DaySection
            key={s.day || 'ideas'}
            tripId={trip.id}
            day={s.day}
            heading={s.heading}
            subheading={s.subheading}
            color={s.color}
            items={s.items}
            dayOptions={dayOptions}
            pins={pins}
            legs={legs}
            near={near}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        ))}
      </div>
    </div>
  )
}

/** Groups stops into days, and works out the numbered, colored pins and route lines for the map. */
function buildPlan(trip: Trip, items: Item[]) {
  const days = listDays(trip.startDate, trip.endDate)
  const dayOptions: DayOption[] = [
    { value: '', label: 'Ideas (no day yet)' },
    ...days.map((d, i) => ({ value: d, label: `Day ${i + 1} · ${formatDay(d)}` })),
  ]

  // Stops whose day is no longer part of the trip fall back to Ideas.
  const byDay = new Map<string, Item[]>([['', []], ...days.map((d) => [d, []] as [string, Item[]])])
  for (const item of items) (byDay.get(item.day) ?? byDay.get('')!).push(item)

  const sections: Section[] = [
    ...days.map((d, i) => ({
      day: d,
      heading: `Day ${i + 1}`,
      subheading: formatDay(d),
      color: dayColor(i),
      items: sortItems(byDay.get(d)!),
    })),
    { day: '', heading: 'Ideas', subheading: 'Not on a day yet', color: IDEAS_COLOR, items: sortItems(byDay.get('')!) },
  ]

  const pins: PinLabels = new Map()
  const points: MapPoint[] = []
  const hops: Hop[] = []
  for (const s of sections) {
    let prev: (Spot & { id: string }) | null = null
    let number = 0
    for (const item of s.items) {
      if (!hasPin(item)) continue
      number++
      pins.set(item.id, { number, color: s.color })
      points.push({ id: item.id, lng: item.lng, lat: item.lat, number, color: s.color, title: item.title })
      const here = { id: item.id, lat: item.lat, lng: item.lng, name: item.title }
      // Ideas aren't in any order, so only real days get hops between stops.
      if (s.day && prev) {
        const mode = legMode(prev, here, trip.travelMode)
        hops.push({ toId: item.id, a: prev, b: here, mode, key: routeKey(mode, prev, here), color: s.color })
      }
      prev = here
    }
  }

  return { days, sections, dayOptions, pins, points, hops }
}

/** Travel time for each hop (the real street route when known, else an estimate) and the map lines. */
function buildLegs(hops: Hop[], cached: Map<string, CachedRoute> | undefined) {
  const legs = new Map<string, Leg>()
  const routes: MapRoute[] = []
  for (const h of hops) {
    const route = h.key ? cached?.get(h.key) : undefined
    const est = estimateLeg(h.a, h.b, h.mode)
    legs.set(h.toId, {
      mode: h.mode,
      from: h.a,
      to: h.b,
      distance: route?.distance ?? est.distance,
      duration: route?.duration ?? est.duration,
      estimated: !route,
    })
    routes.push(
      route
        ? { color: h.color, coords: route.coords, dashed: false }
        : { color: h.color, coords: [[h.a.lng, h.a.lat] as LngLat, [h.b.lng, h.b.lat] as LngLat], dashed: true },
    )
  }
  return { legs, routes }
}

/** Looks up the destination's location once (while online) so the map can start there. */
function useDestinationCenter(trip: Trip | undefined, online: boolean) {
  const tripId = trip?.id
  const destination = trip?.destination.trim() ?? ''
  const stale = !!trip && !!destination && trip.centerFor !== destination
  useEffect(() => {
    if (!tripId || !stale || !online) return
    const ctrl = new AbortController()
    searchPlaces(destination, { limit: 1, signal: ctrl.signal })
      .then(([place]) => {
        if (place) return db.trips.update(tripId, { center: [place.lng, place.lat], centerFor: destination })
      })
      .catch(() => {
        // No connection or no match: the map just starts zoomed out.
      })
    return () => ctrl.abort()
  }, [tripId, destination, stale, online])
}
