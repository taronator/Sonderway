import { STYLE_URL } from './mapStyle'

/** [west, south, east, north] in degrees. */
export type Bounds = [number, number, number, number]

/** OpenFreeMap's vector tiles stop at zoom 14; closer zooms reuse them, so 14 is enough for street level. */
const MAX_ZOOM = 14
/** Keeps a huge area from filling the phone: about 60 MB of tiles at most. */
export const TILE_LIMIT = 4000

/** A box around the given points, padded by `padKm` on every side. */
export function boundsAround(points: { lat: number; lng: number }[], padKm = 2): Bounds | null {
  if (!points.length) return null
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of points) {
    w = Math.min(w, p.lng)
    e = Math.max(e, p.lng)
    s = Math.min(s, p.lat)
    n = Math.max(n, p.lat)
  }
  const dLat = padKm / 111
  const dLng = padKm / (111 * Math.cos((((s + n) / 2) * Math.PI) / 180))
  return [w - dLng, s - dLat, e + dLng, n + dLat]
}

function tileX(lng: number, z: number) {
  return Math.floor(((lng + 180) / 360) * 2 ** z)
}

function tileY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

/** Every tile (z/x/y) covering the box from zoom 0 up to `maxZoom`. */
export function tilesFor(b: Bounds, maxZoom = MAX_ZOOM): [number, number, number][] {
  const tiles: [number, number, number][] = []
  for (let z = 0; z <= maxZoom; z++) {
    const max = 2 ** z - 1
    const x0 = Math.max(0, tileX(b[0], z))
    const x1 = Math.min(max, tileX(b[2], z))
    const y0 = Math.max(0, tileY(b[3], z))
    const y1 = Math.min(max, tileY(b[1], z))
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([z, x, y])
  }
  return tiles
}

export interface SaveProgress {
  done: number
  total: number
  failed: number
}

/**
 * Downloads the map tiles for an area so the map keeps working with no signal. The app's service
 * worker stores every map response it sees, so fetching the tiles once is enough to keep them.
 */
export async function saveMapArea(
  b: Bounds,
  onProgress: (p: SaveProgress) => void,
  signal: AbortSignal,
): Promise<SaveProgress> {
  const style = (await (await fetch(STYLE_URL, { signal })).json()) as {
    sources: Record<string, { type: string; url?: string; tiles?: string[] }>
  }
  const templates: string[] = []
  for (const source of Object.values(style.sources)) {
    if (source.type !== 'vector') continue
    if (source.tiles?.length) templates.push(source.tiles[0])
    else if (source.url) {
      const tilejson = (await (await fetch(source.url, { signal })).json()) as { tiles: string[] }
      if (tilejson.tiles?.length) templates.push(tilejson.tiles[0])
    }
  }
  if (!templates.length) throw new Error("Couldn't read the map's tile address.")

  const tiles = tilesFor(b)
  const urls = templates.flatMap((t) =>
    tiles.map(([z, x, y]) => t.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))),
  )
  const progress: SaveProgress = { done: 0, total: urls.length, failed: 0 }
  onProgress({ ...progress })

  let next = 0
  async function worker() {
    while (next < urls.length && !signal.aborted) {
      const url = urls[next++]
      try {
        const res = await fetch(url, { signal })
        if (!res.ok) progress.failed++
        await res.arrayBuffer()
      } catch {
        if (signal.aborted) return
        progress.failed++
      }
      progress.done++
      if (progress.done % 20 === 0 || progress.done === progress.total) onProgress({ ...progress })
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return progress
}

/** Whether a service worker is in control, i.e. whether downloaded tiles will actually be kept. */
export function canKeepTiles(): boolean {
  return !!navigator.serviceWorker?.controller
}
