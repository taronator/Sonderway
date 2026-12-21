import { useEffect, useRef, useState } from 'react'
import { addItem, deleteItem, ITEM_KINDS, updateItem, type Item } from '../db'
import { formatTime } from '../dates'
import type { LngLat } from '../geocode'
import { ItemForm, type DayOption } from './ItemForm'

/** Map pin label for a stop: its number within the day and the day's color. */
export type PinLabels = Map<string, { number: number; color: string }>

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
  near?: LngLat
  selectedId: string | null
  onSelect: (id: string) => void
}

export function DaySection(props: Props) {
  const { tripId, day, heading, subheading, color, items, dayOptions, pins, near, selectedId, onSelect } = props
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  return (
    <section className="day" aria-label={heading}>
      <header className="day-head">
        <span className="day-dot" style={{ background: color }} aria-hidden />
        <h2>{heading}</h2>
        {subheading && <span className="muted">{subheading}</span>}
      </header>

      {items.length > 0 && (
        <ol className="stops">
          {items.map((item) =>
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
                onSelect={() => onSelect(item.id)}
                onEdit={() => setEditingId(item.id)}
              />
            ),
          )}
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

interface StopProps {
  item: Item
  pin?: { number: number; color: string }
  selected: boolean
  onSelect: () => void
  onEdit: () => void
}

function Stop({ item, pin, selected, onSelect, onEdit }: StopProps) {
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
          {item.time && <time className="stop-time">{formatTime(item.time)}</time>}
          {item.title}
        </p>
        {item.address && <p className="stop-addr">{item.address}</p>}
        {item.notes && <p className="stop-notes">{item.notes}</p>}
      </div>
      <div className="stop-actions">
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
