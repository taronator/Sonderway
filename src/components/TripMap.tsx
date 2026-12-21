import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { LngLat } from '../geocode'
import { STYLE_URL } from '../mapStyle'
import { useOnline } from '../useOnline'

// Point MapLibre at its worker file explicitly so it loads the same way in dev and in the built app.
setWorkerUrl(workerUrl)

export interface MapPoint {
  id: string
  lng: number
  lat: number
  /** Position within its day, shown on the pin. */
  number: number
  color: string
  title: string
}

/** A line between stops, in visiting order. */
export interface MapRoute {
  color: string
  coords: LngLat[]
  /** Dashed = a straight guide line (no street route known, or a transit hop); solid = the real street route. */
  dashed: boolean
}

interface Props {
  points: MapPoint[]
  routes: MapRoute[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** Where to look when nothing is pinned yet, e.g. the trip's destination. */
  center?: LngLat
}

export default function TripMap({ points, routes, selectedId, onSelect, center }: Props) {
  const online = useOnline()
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLButtonElement }>())
  const popup = useRef<Popup | null>(null)
  const onSelectRef = useRef(onSelect)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  // Create the map once.
  useEffect(() => {
    const map = new MapLibreMap({
      container: box.current!,
      style: STYLE_URL,
      center: [0, 20],
      zoom: 1,
      attributionControl: { compact: true },
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', () => {
      map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'routes-dashed',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'dashed'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.8, 'line-dasharray': [1.5, 1.5] },
      })
      map.addLayer({
        id: 'routes-solid',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'dashed'], false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.85 },
      })
      setLoaded(true)
    })
    mapRef.current = map
    popup.current = new Popup({ offset: 18, closeButton: false, closeOnClick: false })
    const current = markers.current
    return () => {
      map.remove()
      mapRef.current = null
      current.clear()
    }
  }, [])

  // Keep one marker per pinned stop, in sync with the plan.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const seen = new Set<string>()
    for (const p of points) {
      seen.add(p.id)
      let m = markers.current.get(p.id)
      if (!m) {
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'pin'
        const id = p.id
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          onSelectRef.current(id)
        })
        m = { marker: new Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map), el }
        markers.current.set(p.id, m)
      }
      m.marker.setLngLat([p.lng, p.lat])
      m.el.textContent = String(p.number)
      m.el.style.background = p.color
      m.el.title = p.title
      m.el.setAttribute('aria-label', `${p.number}. ${p.title}`)
      m.el.classList.toggle('selected', p.id === selectedId)
    }
    for (const [id, m] of markers.current) {
      if (!seen.has(id)) {
        m.marker.remove()
        markers.current.delete(id)
      }
    }
  }, [points, selectedId])

  // Day route lines.
  useEffect(() => {
    if (!loaded) return
    const source = mapRef.current?.getSource('routes') as GeoJSONSource | undefined
    source?.setData({
      type: 'FeatureCollection',
      features: routes.map((r) => ({
        type: 'Feature',
        properties: { color: r.color, dashed: r.dashed },
        geometry: { type: 'LineString', coordinates: r.coords },
      })),
    })
  }, [routes, loaded])

  // Fit the view to all pins whenever the set of pins changes (not when one is just selected).
  const pinsKey = points.map((p) => `${p.id}:${p.lng},${p.lat}`).join('|')
  const centerKey = center?.join(',') ?? ''
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (points.length === 0) {
      if (center) map.jumpTo({ center, zoom: 11 })
      return
    }
    if (points.length === 1) {
      map.easeTo({ center: [points[0].lng, points[0].lat], zoom: 13, duration: 500 })
      return
    }
    const bounds = new LngLatBounds()
    for (const p of points) bounds.extend([p.lng, p.lat])
    map.fitBounds(bounds, { padding: 60, maxZoom: 14, duration: 500 })
    // pinsKey/centerKey capture exactly when the view should change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsKey, centerKey])

  // Fly to the selected stop and label it.
  useEffect(() => {
    const map = mapRef.current
    const p = points.find((x) => x.id === selectedId)
    if (!map || !p) {
      popup.current?.remove()
      return
    }
    map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 13), duration: 500 })
    popup.current?.setLngLat([p.lng, p.lat]).setText(p.title).addTo(map)
    // Only react to selection changes; marker updates are handled above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  return (
    <div className="map-box">
      <div ref={box} className="map" />
      {!online && <p className="map-note">Offline · showing map areas you've already viewed</p>}
      {online && points.length === 0 && (
        <p className="map-note">Pick a place from the suggestions when adding a stop to pin it here.</p>
      )}
    </div>
  )
}
