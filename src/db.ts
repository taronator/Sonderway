import Dexie, { type EntityTable } from 'dexie'
import { listDays } from './dates'

export interface Trip {
  id: string
  name: string
  destination: string
  /** ISO date (YYYY-MM-DD), or empty when not decided yet. */
  startDate: string
  endDate: string
  /** Map center for the destination as [lng, lat], looked up once and kept for offline use. */
  center?: [number, number]
  /** The destination text `center` was looked up for; a mismatch means look it up again. */
  centerFor?: string
  /** How longer hops between stops are travelled. Short hops are always walked. Defaults to transit. */
  travelMode?: TravelMode
  createdAt: number
  updatedAt: number
}

export type NewTrip = Pick<Trip, 'name' | 'destination' | 'startDate' | 'endDate'>

export type TravelMode = 'transit' | 'walk' | 'drive'

export type ItemKind = 'place' | 'food' | 'stay' | 'transport' | 'activity'

export const ITEM_KINDS: { value: ItemKind; label: string; icon: string }[] = [
  { value: 'place', label: 'Place', icon: '📍' },
  { value: 'food', label: 'Food', icon: '🍽️' },
  { value: 'activity', label: 'Activity', icon: '🎟️' },
  { value: 'stay', label: 'Stay', icon: '🛏️' },
  { value: 'transport', label: 'Transport', icon: '🚆' },
]

/** One stop in a trip's plan. */
export interface Item {
  id: string
  tripId: string
  /** ISO date of the day it's planned for, or empty for "Ideas" (not scheduled yet). */
  day: string
  /** "HH:MM" (24h), or empty when there's no set time. */
  time: string
  title: string
  kind: ItemKind
  notes: string
  /** Map pin, set when the stop was picked from place search. */
  lat?: number
  lng?: number
  /** Street / city line shown under the stop's name. */
  address?: string
  /** Position within its day; lower comes first. Can be fractional after inserting between two stops. */
  order: number
  createdAt: number
  updatedAt: number
}

export type ItemInput = Pick<Item, 'day' | 'time' | 'title' | 'kind' | 'notes' | 'lat' | 'lng' | 'address'>

export const hasPin = (i: Pick<Item, 'lat' | 'lng'>): i is { lat: number; lng: number } =>
  typeof i.lat === 'number' && typeof i.lng === 'number'

/** A route between two stops fetched from the routing server, kept so it shows offline. */
export interface CachedRoute {
  /** `${profile}:${from};${to}` with coordinates rounded to ~1 m. */
  key: string
  /** Meters along the route. */
  distance: number
  /** Seconds. */
  duration: number
  /** The path as [lng, lat] points, for drawing on the map. */
  coords: [number, number][]
  savedAt: number
}

/** Everything lives in IndexedDB on the device, so it works with no connection. */
export const db = new Dexie('sonderway') as Dexie & {
  trips: EntityTable<Trip, 'id'>
  items: EntityTable<Item, 'id'>
  routes: EntityTable<CachedRoute, 'key'>
}

db.version(1).stores({
  trips: '&id, updatedAt, startDate',
})
db.version(2).stores({
  trips: '&id, updatedAt, startDate',
  items: '&id, tripId, [tripId+day]',
})
// v3: stops get a manual `order` within their day (seeded from the old time-then-added sort),
// and fetched routes are cached for offline use.
db.version(3)
  .stores({
    trips: '&id, updatedAt, startDate',
    items: '&id, tripId, [tripId+day]',
    routes: '&key, savedAt',
  })
  .upgrade(async (tx) => {
    const items = (await tx.table('items').toArray()) as Item[]
    const groups = new Map<string, Item[]>()
    for (const item of items) {
      const k = `${item.tripId}|${item.day}`
      groups.set(k, [...(groups.get(k) ?? []), item])
    }
    for (const group of groups.values()) {
      const sorted = [...group].sort(legacyCompare)
      for (let i = 0; i < sorted.length; i++) await tx.table('items').update(sorted[i].id, { order: i + 1 })
    }
  })

/** The pre-v3 sort: timed stops first in time order, then untimed ones in the order they were added. */
function legacyCompare(a: Item, b: Item) {
  if (a.time && b.time) return a.time.localeCompare(b.time) || a.createdAt - b.createdAt
  if (a.time) return -1
  if (b.time) return 1
  return a.createdAt - b.createdAt
}

export async function createTrip(input: NewTrip): Promise<Trip> {
  const now = Date.now()
  const trip: Trip = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    destination: input.destination.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    createdAt: now,
    updatedAt: now,
  }
  await db.trips.add(trip)
  return trip
}

/**
 * Where a stop lands when the trip's dates change: it keeps its day number
 * (Day 2 stays Day 2, on the new date). Stops on days the trip no longer has go to Ideas ('').
 */
export function remapDay(day: string, oldDays: string[], newDays: string[]): string {
  if (!day) return ''
  const index = oldDays.indexOf(day)
  return index >= 0 && index < newDays.length ? newDays[index] : ''
}

/** Saves new trip details and moves its stops to match the new dates. */
export function updateTrip(trip: Trip, input: NewTrip) {
  const now = Date.now()
  const oldDays = listDays(trip.startDate, trip.endDate)
  const newDays = listDays(input.startDate, input.endDate)
  return db.transaction('rw', db.trips, db.items, async () => {
    await db.trips.update(trip.id, {
      name: input.name.trim(),
      destination: input.destination.trim(),
      startDate: input.startDate,
      endDate: input.endDate,
      updatedAt: now,
    })
    const items = await db.items.where('tripId').equals(trip.id).toArray()
    for (const item of items) {
      const day = remapDay(item.day, oldDays, newDays)
      if (day !== item.day) await db.items.update(item.id, { day, updatedAt: now })
    }
  })
}

/** Deletes the trip and everything planned in it. */
export function deleteTrip(id: string) {
  return db.transaction('rw', db.trips, db.items, async () => {
    await db.items.where('tripId').equals(id).delete()
    await db.trips.delete(id)
  })
}

/** Returns an error message, or null when the trip is valid. */
export function validateTrip(input: NewTrip): string | null {
  if (!input.name.trim()) return 'Give your trip a name.'
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    return 'The trip has to end on or after the day it starts.'
  }
  return null
}

/** Bumps the trip so recently planned trips sort to the top of the list. */
function touchTrip(tripId: string, now: number) {
  return db.trips.update(tripId, { updatedAt: now })
}

export function addItem(tripId: string, input: ItemInput) {
  const now = Date.now()
  return db.transaction('rw', db.trips, db.items, async () => {
    const dayItems = await itemsOn(tripId, input.day)
    await db.items.add({
      id: crypto.randomUUID(),
      tripId,
      ...clean(input),
      order: orderForInsert(dayItems, input.time),
      createdAt: now,
      updatedAt: now,
    })
    await touchTrip(tripId, now)
  })
}

export function updateItem(item: Item, input: ItemInput) {
  const now = Date.now()
  return db.transaction('rw', db.trips, db.items, async () => {
    const changes: Partial<Item> = { ...clean(input), updatedAt: now }
    // A stop that moves day, or gets a new time, is placed where its time fits in the day's order.
    if (input.day !== item.day || (input.time && input.time !== item.time)) {
      const others = (await itemsOn(item.tripId, input.day)).filter((i) => i.id !== item.id)
      changes.order = orderForInsert(others, input.time)
    }
    await db.items.update(item.id, changes)
    await touchTrip(item.tripId, now)
  })
}

/** A day's stops in plan order. */
async function itemsOn(tripId: string, day: string) {
  return sortItems(await db.items.where('[tripId+day]').equals([tripId, day]).toArray())
}

/**
 * Where a new stop goes in a day's order: a timed stop goes before the first stop with a later
 * time (so a 9:00 breakfast lands ahead of an 11:00 museum); anything else goes at the end.
 */
export function orderForInsert(sorted: Pick<Item, 'order' | 'time'>[], time: string): number {
  const last = sorted.length ? sorted[sorted.length - 1].order : 0
  if (!time) return last + 1
  const index = sorted.findIndex((i) => i.time && i.time > time)
  if (index < 0) return last + 1
  const after = sorted[index].order
  const before = index > 0 ? sorted[index - 1].order : after - 1
  return (before + after) / 2
}

/** Moves a stop one place up or down within its day. */
export function moveItem(item: Item, direction: -1 | 1) {
  return db.transaction('rw', db.trips, db.items, async () => {
    const sorted = await itemsOn(item.tripId, item.day)
    const from = sorted.findIndex((i) => i.id === item.id)
    const to = from + direction
    if (from < 0 || to < 0 || to >= sorted.length) return
    ;[sorted[from], sorted[to]] = [sorted[to], sorted[from]]
    await renumber(sorted.map((i) => i.id))
    await touchTrip(item.tripId, Date.now())
  })
}

/** Saves a new visiting order for one day's stops, e.g. after optimizing the route. */
export function setDayOrder(tripId: string, ids: string[]) {
  return db.transaction('rw', db.trips, db.items, async () => {
    await renumber(ids)
    await touchTrip(tripId, Date.now())
  })
}

async function renumber(ids: string[]) {
  const now = Date.now()
  for (let i = 0; i < ids.length; i++) await db.items.update(ids[i], { order: i + 1, updatedAt: now })
}

export function setTravelMode(tripId: string, travelMode: TravelMode) {
  return db.trips.update(tripId, { travelMode, updatedAt: Date.now() })
}

export function deleteItem(item: Item) {
  return db.transaction('rw', db.trips, db.items, async () => {
    await db.items.delete(item.id)
    await touchTrip(item.tripId, Date.now())
  })
}

/** Trims text and makes sure a removed pin clears lat, lng and address together. */
function clean(input: ItemInput): ItemInput {
  const pinned = hasPin(input)
  return {
    ...input,
    title: input.title.trim(),
    notes: input.notes.trim(),
    // undefined tells Dexie to delete the field on update.
    lat: pinned ? input.lat : undefined,
    lng: pinned ? input.lng : undefined,
    address: pinned ? input.address : undefined,
  }
}

/** A day's stops in the order they'll be visited. */
export function sortItems<T extends Pick<Item, 'order' | 'createdAt'>>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt)
}
