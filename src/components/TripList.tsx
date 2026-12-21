import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { exportTrips, importTrips } from '../backup'
import { createTrip, db } from '../db'
import { TripForm } from './TripForm'
import { TripCard } from './TripCard'

export function TripList() {
  const [creating, setCreating] = useState(false)
  const [backupNote, setBackupNote] = useState<{ text: string; error?: boolean } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // Re-renders automatically whenever the trips table changes.
  const trips = useLiveQuery(() => db.trips.orderBy('updatedAt').reverse().toArray())
  const counts = useLiveQuery(async () => {
    const byTrip: Record<string, number> = {}
    await db.items.each((i) => {
      byTrip[i.tripId] = (byTrip[i.tripId] ?? 0) + 1
    })
    return byTrip
  })

  return (
    <>
      <section className="intro">
        <h1>Your trips</h1>
        {!creating && <button onClick={() => setCreating(true)}>+ New trip</button>}
      </section>

      <div className="backup-row">
        {!!trips?.length && (
          <button className="ghost small" onClick={() => void exportTrips()}>
            Back up all trips
          </button>
        )}
        <button className="ghost small" onClick={() => fileInput.current?.click()}>
          Import a backup
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              const r = await importTrips(file)
              const parts = [r.added && `${r.added} new`, r.replaced && `${r.replaced} restored`].filter(Boolean)
              setBackupNote({ text: `Imported ${parts.join(', ') || 'nothing'} (${r.stops} stops).` })
            } catch (err) {
              setBackupNote({ text: err instanceof Error ? err.message : "Couldn't read that file.", error: true })
            }
          }}
        />
        {backupNote && (
          <span className={backupNote.error ? 'error' : 'muted'} role="status">
            {backupNote.text}
          </span>
        )}
      </div>

      {creating && (
        <TripForm
          heading="New trip"
          initial={{ name: '', destination: '', startDate: '', endDate: '' }}
          submitLabel="Create trip"
          onSubmit={async (trip) => {
            await createTrip(trip)
            setCreating(false)
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      {trips === undefined ? null : trips.length === 0 ? (
        !creating && (
          <div className="empty">
            <p>No trips yet.</p>
            <p className="muted">Create one. It's saved right on this device, so it works with no signal.</p>
          </div>
        )
      ) : (
        <ul className="trips">
          {trips.map((t) => (
            <TripCard key={t.id} trip={t} stops={counts?.[t.id] ?? 0} />
          ))}
        </ul>
      )}
    </>
  )
}
