import { db, type Item, type Trip } from './db'

/** The file format for backups, so a newer app can still read older files. */
interface BackupFile {
  app: 'sonderway'
  version: 1
  exportedAt: string
  trips: Trip[]
  items: Item[]
}

/** Saves one trip (or every trip) to a .json file the person can keep anywhere. */
export async function exportTrips(tripIds?: string[]) {
  const trips = tripIds ? (await db.trips.bulkGet(tripIds)).filter((t): t is Trip => !!t) : await db.trips.toArray()
  const ids = new Set(trips.map((t) => t.id))
  const items = (await db.items.toArray()).filter((i) => ids.has(i.tripId))
  const file: BackupFile = { app: 'sonderway', version: 1, exportedAt: new Date().toISOString(), trips, items }

  const name =
    trips.length === 1 ? `${slug(trips[0].name) || 'trip'}-sonderway.json` : `sonderway-backup-${today()}.json`
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export interface ImportResult {
  added: number
  replaced: number
  stops: number
}

/**
 * Reads a backup file. A trip that's already on this device is replaced by the copy in the file
 * (with its stops), so importing your own backup restores it rather than duplicating it.
 */
export async function importTrips(file: File): Promise<ImportResult> {
  const data = parseBackup(await file.text())
  let added = 0
  let replaced = 0
  await db.transaction('rw', db.trips, db.items, async () => {
    for (const trip of data.trips) {
      if (await db.trips.get(trip.id)) {
        replaced++
        await db.items.where('tripId').equals(trip.id).delete()
      } else {
        added++
      }
      await db.trips.put(trip)
    }
    await db.items.bulkPut(data.items)
  })
  return { added, replaced, stops: data.items.length }
}

/** Checks a backup's shape and fills in anything an older file may be missing. */
export function parseBackup(text: string): { trips: Trip[]; items: Item[] } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error("That file isn't a Sonderway backup (it isn't valid JSON).")
  }
  const data = raw as Partial<BackupFile>
  if (!data || data.app !== 'sonderway' || !Array.isArray(data.trips) || !Array.isArray(data.items)) {
    throw new Error("That file isn't a Sonderway backup.")
  }
  const trips = data.trips.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string')
  const tripIds = new Set(trips.map((t) => t.id))
  const now = Date.now()
  const items = data.items
    .filter((i) => i && typeof i.id === 'string' && tripIds.has(i.tripId) && typeof i.title === 'string')
    .map((i, index) => ({
      ...i,
      day: i.day ?? '',
      time: i.time ?? '',
      notes: i.notes ?? '',
      kind: i.kind ?? 'place',
      order: typeof i.order === 'number' ? i.order : index + 1,
      createdAt: i.createdAt ?? now,
      updatedAt: i.updatedAt ?? now,
    }))
  return {
    trips: trips.map((t) => ({
      ...t,
      destination: t.destination ?? '',
      startDate: t.startDate ?? '',
      endDate: t.endDate ?? '',
      createdAt: t.createdAt ?? now,
      updatedAt: t.updatedAt ?? now,
    })),
    items,
  }
}

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function today() {
  return new Date().toISOString().slice(0, 10)
}
