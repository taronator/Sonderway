import { useRef, useState } from 'react'
import type { LngLat } from '../geocode'
import { boundsAround, canKeepTiles, saveMapArea, tilesFor, TILE_LIMIT, type SaveProgress } from '../offlineMap'

interface Props {
  points: { lat: number; lng: number }[]
  center?: LngLat
  online: boolean
}

/** Downloads the map around the trip's stops so it works with no signal. */
export function SaveMapOffline({ points, center, online }: Props) {
  const [progress, setProgress] = useState<SaveProgress | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const ctrl = useRef<AbortController | null>(null)

  const area = points.length ? points : center ? [{ lng: center[0], lat: center[1] }] : []
  // A lone point (just the destination) gets a wider box: roughly a city.
  const bounds = boundsAround(area, points.length > 1 ? 2 : 8)
  if (!bounds) return null

  async function save() {
    if (!bounds) return
    const count = tilesFor(bounds).length
    if (count > TILE_LIMIT) {
      setMessage('That area is too big to save in one go. Save one city at a time by keeping each trip to one area.')
      return
    }
    if (!canKeepTiles()) {
      setMessage("Map saving only works in the installed app (the version served by your homelab), not in dev mode.")
      return
    }
    setMessage(null)
    ctrl.current = new AbortController()
    try {
      const result = await saveMapArea(bounds, setProgress, ctrl.current.signal)
      setMessage(
        result.failed
          ? `Saved, but ${result.failed} pieces didn't download. Try again on better Wi-Fi.`
          : 'Map saved for offline. Areas around your stops will show with no signal.',
      )
    } catch {
      if (!ctrl.current.signal.aborted) setMessage("Couldn't save the map. Check your connection and try again.")
    } finally {
      setProgress(null)
      ctrl.current = null
    }
  }

  if (progress) {
    return (
      <span className="save-map">
        Saving map {Math.round((progress.done / Math.max(1, progress.total)) * 100)}%
        <button className="ghost small" onClick={() => ctrl.current?.abort()}>
          Stop
        </button>
      </span>
    )
  }

  return (
    <>
      <button
        className="ghost small"
        onClick={save}
        disabled={!online}
        title={online ? 'Download the map around your stops for use with no signal' : 'Connect to save the map'}
      >
        Save map offline
      </button>
      {message && (
        <p className="muted small-print save-map-note" role="status">
          {message}
        </p>
      )}
    </>
  )
}
