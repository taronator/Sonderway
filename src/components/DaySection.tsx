import { useEffect, useMemo, useRef, useState } from 'react'
import { addItem, deleteItem, hasPin, ITEM_KINDS, moveItem, setDayOrder, updateItem, type Item } from '../db'
import { formatTime } from '../dates'
import type { LngLat } from '../geocode'
import {
  directionsLinks,
  formatDistance,
  formatDuration,
  LEG_ICON,
  LEG_LABEL,
  optimizeDay,
  type LegMode,
  type OptimizeResult,
  type Spot,
} from '../routing'
import { ItemForm, type DayOption } from './ItemForm'

/** Map pin label for a stop: its number within the day and the day's color. */
export type PinLabels = Map<string, { number: number; color: string }>

/** Getting from the previous pinned stop to this one. */
export interface Leg {
  mode: LegMode
  from: Spot
  to: Spot
  /** Meters. */
  distance: number
  /** Seconds. */
  duration: number
  /** True when it's a rough estimate rather than a real street route. */
  estimated: boolean
}

interface Props {
  tripId: string
  /** ISO date, or '' for the Ideas section. */
  day: string
  heading: string
  subheading?: string
  color: string
  items: Item[]
  dayOptions: DayOption[]
  pins: PinLabels
  /** Keyed by the stop each leg arrives at. */
  legs: Map<string, Leg>
  near?: LngLat
  selectedId: string | null
  onSelect: (id: string) => void
}

/** Phones get the Naver Map app link (it only opens where the app is installed). */
const isPhone = () =>
  /iPhone|iPad|Android/i.test(navigator.userAgent) || (window.matchMedia?.('(pointer: coarse)').matches ?? false)

export function DaySection(props: Props) {
  const { tripId, day, heading, subheading, color, items, dayOptions, pins, legs, near, selectedId, onSelect } = props
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [optimized, setPreview] = useState<(OptimizeResult<Item> & { forKey: string }) | null>(null)

  const dayLegs = items.map((i) => legs.get(i.id)).filter((l): l is Leg => !!l)
  const travel = dayLegs.reduce((t, l) => ({ d: t.d + l.distance, s: t.s + l.duration, est: t.est || l.estimated }), {
    d: 0,
    s: 0,
    est: false,
  })
  const pinnedCount = items.filter(hasPin).length

  // A preview only counts for the day as it was when it was made; any change makes it stale.
  const itemsKey = items.map((i) => `${i.id}:${i.order}:${i.lat},${i.lng}`).join('|')
  const preview = optimized?.forKey === itemsKey ? optimized : null

  function optimize() {
    const first = items.find(hasPin)
    const last = [...items].reverse().find(hasPin)
    // Ending at a place to stay (back at the hotel) keeps it last; otherwise the last stop can move.
    const keepLast = !!last && last !== first && last.kind === 'stay'
    setPreview({ ...optimizeDay(items, { keepLast }), forKey: itemsKey })
  }

  const previewIds = useMemo(() => preview?.order.map((i) => i.id).join('|'), [preview])
  const unchanged = preview && previewIds === items.map((i) => i.id).join('|')

  return (
    <section className="day" aria-label={heading}>
      <header className="day-head">
        <span className="day-dot" style={{ background: color }} aria-hidden />
        <h2>{heading}</h2>
        {subheading && <span className="muted">{subheading}</span>}
        {day && dayLegs.length > 0 && (
          <span className="day-travel" title="Total time getting between stops">
            {travel.est ? '~' : ''}
            {formatDuration(travel.s)} travel · {formatDistance(travel.d)}
          </span>
        )}
      </header>

      {day && pinnedCount >= 3 && !preview && (
        <button className="ghost small optimize" onClick={optimize}>
          ✨ Optimize route
        </button>
      )}

      {preview && (
        <div className="optimize-preview" role="status">
          {unchanged ? (
            <p>This day is already in a good order.</p>
          ) : (
            <>
              <p>
                <strong>Shorter by about {formatDistance(preview.before - preview.after)}</strong>{' '}
                <span className="muted">
                  ({formatDistance(preview.before)} → {formatDistance(preview.after)} as the crow flies)
                </span>
              </p>
              <ol>
                {preview.order.map((i) => (
                  <li key={i.id}>{i.title}</li>
                ))}
              </ol>
              <p className="muted small-print">
                The first stop stays first{preview.order.at(-1)?.kind === 'stay' ? ' and your stay stays last' : ''}.
                Check any stops with set times still fit.
              </p>
            </>
          )}
          <div className="actions">
            <button className="ghost small" onClick={() => setPreview(null)}>
              {unchanged ? 'OK' : 'Keep my order'}
            </button>
            {!unchanged && (
              <button
                className="small"
                onClick={async () => {
                  await setDayOrder(
                    tripId,
                    preview.order.map((i) => i.id),
                  )
                  setPreview(null)
                }}
              >
                Use new order
              </button>
            )}
          </div>
        </div>
      )}

      {items.length > 0 && (
        <ol className="stops">
          {items.map((item, index) => {
            const leg = legs.get(item.id)
            return [
              leg && day ? <LegRow key={`leg-${item.id}`} leg={leg} /> : null,
              editingId === item.id ? (
                <li key={item.id} className="stop editing">
                  <ItemForm
                    initial={{
                      day: item.day,
                      time: item.time,
                      title: item.title,
                      kind: item.kind,
                      notes: item.notes,
                      lat: item.lat,
                      lng: item.lng,
                      address: item.address,
                    }}
                    dayOptions={dayOptions}
                    near={near}
                    submitLabel="Save"
                    onSubmit={async (input) => {
                      await updateItem(item, input)
                      setEditingId(null)
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                </li>
              ) : (
                <Stop
                  key={item.id}
                  item={item}
                  pin={pins.get(item.id)}
                  selected={item.id === selectedId}
                  canUp={index > 0}
                  canDown={index < items.length - 1}
                  timeOutOfOrder={!!item.time && items.slice(0, index).some((p) => p.time && p.time > item.time)}
                  onSelect={() => onSelect(item.id)}
                  onEdit={() => setEditingId(item.id)}
                />
              ),
            ]
          })}
        </ol>
      )}

      {adding ? (
        <ItemForm
          initial={{ day, time: '', title: '', kind: 'place', notes: '' }}
          near={near}
          submitLabel="Add"
          onSubmit={async (input) => {
            await addItem(tripId, input)
            setAdding(false)
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button className="add-stop" onClick={() => setAdding(true)}>
          + Add {items.length ? 'another' : day ? 'a stop' : 'an idea'}
        </button>
      )}
    </section>
  )
}

function LegRow({ leg }: { leg: Leg }) {
  const [open, setOpen] = useState(false)
  const links = open ? directionsLinks(leg.from, leg.to, leg.mode, isPhone()) : []
  return (
    <li className="leg">
      <button
        type="button"
        className="leg-line"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={leg.estimated ? 'Estimate. Open directions for live times.' : 'Street route'}
      >
        <span aria-hidden>{LEG_ICON[leg.mode]}</span>
        <span>
          {leg.estimated ? '~' : ''}
          {formatDuration(leg.duration)}
        </span>
        <span className="muted">
          {LEG_LABEL[leg.mode].toLowerCase()} · {formatDistance(leg.distance)}
        </span>
        <span className="leg-more" aria-hidden>
          {open ? '▴' : 'Directions ▾'}
        </span>
      </button>
      {open && (
        <div className="leg-links">
          {links.map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          ))}
          {leg.mode === 'transit' && (
            <span className="muted small-print">Transit times are estimates; the map app has live ones.</span>
          )}
        </div>
      )}
    </li>
  )
}

interface StopProps {
  item: Item
  pin?: { number: number; color: string }
  selected: boolean
  canUp: boolean
  canDown: boolean
  /** Its time is earlier than a stop listed before it. */
  timeOutOfOrder: boolean
  onSelect: () => void
  onEdit: () => void
}

function Stop({ item, pin, selected, canUp, canDown, timeOutOfOrder, onSelect, onEdit }: StopProps) {
  const kind = ITEM_KINDS.find((k) => k.value === item.kind) ?? ITEM_KINDS[0]
  const ref = useRef<HTMLLIElement>(null)

  // When picked on the map, bring the stop into view in the list.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  function remove() {
    if (confirm(`Remove “${item.title}”?`)) void deleteItem(item)
  }

  return (
    <li ref={ref} className={`stop kind-${item.kind}${selected ? ' selected' : ''}`}>
      {pin ? (
        <button
          className="stop-pin"
          style={{ background: pin.color }}
          onClick={onSelect}
          aria-label={`Show ${item.title} on the map`}
          title="Show on map"
        >
          {pin.number}
        </button>
      ) : (
        <span className="stop-icon" title={`${kind.label} (not pinned on the map)`} aria-hidden>
          {kind.icon}
        </span>
      )}
      <div className="stop-body" onClick={pin ? onSelect : undefined}>
        <p className="stop-title">
          {item.time && (
            <time className={`stop-time${timeOutOfOrder ? ' out-of-order' : ''}`} title={timeOutOfOrder ? 'Earlier than a stop above it' : undefined}>
              {timeOutOfOrder ? '⚠ ' : ''}
              {formatTime(item.time)}
            </time>
          )}
          {item.title}
        </p>
        {item.address && <p className="stop-addr">{item.address}</p>}
        {item.notes && <p className="stop-notes">{item.notes}</p>}
      </div>
      <div className="stop-actions">
        <div className="move">
          <button className="ghost tiny" disabled={!canUp} onClick={() => void moveItem(item, -1)} aria-label={`Move ${item.title} up`}>
            ↑
          </button>
          <button className="ghost tiny" disabled={!canDown} onClick={() => void moveItem(item, 1)} aria-label={`Move ${item.title} down`}>
            ↓
          </button>
        </div>
        <button className="ghost small" onClick={onEdit} aria-label={`Edit ${item.title}`}>
          Edit
        </button>
        <button className="ghost small" onClick={remove} aria-label={`Remove ${item.title}`}>
          ✕
        </button>
      </div>
    </li>
  )
}
