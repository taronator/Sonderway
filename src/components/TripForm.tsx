import { useState, type FormEvent } from 'react'
import { validateTrip, type NewTrip } from '../db'

interface Props {
  heading: string
  initial: NewTrip
  submitLabel: string
  onSubmit: (trip: NewTrip) => Promise<void>
  onCancel: () => void
  /** Optional heads-up shown under the dates, e.g. stops that will move to Ideas. */
  note?: (trip: NewTrip) => string | null
}

/** Used both to create a trip and to edit one. */
export function TripForm({ heading, initial, submitLabel, onSubmit, onCancel, note }: Props) {
  const [trip, setTrip] = useState<NewTrip>(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const set = (key: keyof NewTrip) => (e: { target: { value: string } }) =>
    setTrip((t) => ({ ...t, [key]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = validateTrip(trip)
    setError(problem)
    if (problem) return
    setSaving(true)
    try {
      await onSubmit(trip)
    } catch {
      setError("Couldn't save the trip on this device. Check that storage isn't full or blocked.")
      setSaving(false)
    }
  }

  const heads = note?.(trip)

  return (
    <form className="card new-trip" onSubmit={submit} noValidate>
      <h2>{heading}</h2>
      <label>
        <span>Trip name</span>
        <input value={trip.name} onChange={set('name')} placeholder="Summer in Lisbon" autoFocus required />
      </label>
      <label>
        <span>Where to</span>
        <input value={trip.destination} onChange={set('destination')} placeholder="Lisbon, Portugal" />
      </label>
      <div className="row">
        <label>
          <span>Start</span>
          <input type="date" value={trip.startDate} onChange={set('startDate')} />
        </label>
        <label>
          <span>End</span>
          <input type="date" value={trip.endDate} min={trip.startDate || undefined} onChange={set('endDate')} />
        </label>
      </div>
      {heads && <p className="note">{heads}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
