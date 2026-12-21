import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { searchPlaces, type LngLat, type Place } from '../geocode'
import { useOnline } from '../useOnline'

export interface Pin {
  lat: number
  lng: number
  address?: string
}

interface Props {
  title: string
  onTitle: (title: string) => void
  pin: Pin | null
  onPick: (place: Place) => void
  onUnpin: () => void
  /** Biases suggestions toward the trip's area. */
  near?: LngLat
}

type Status = 'idle' | 'loading' | 'done' | 'error'

/** The stop's name field. Typing suggests real places; picking one pins it on the map. */
export function PlaceField({ title, onTitle, pin, onPick, onUnpin, near }: Props) {
  const online = useOnline()
  const listId = useId()
  const [results, setResults] = useState<Place[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  // Only search after the person types, not for the text an edit form starts with.
  const typed = useRef(false)

  const query = title.trim()
  useEffect(() => {
    if (!typed.current || !online || query.length < 3) {
      setResults([])
      setStatus('idle')
      return
    }
    const ctrl = new AbortController()
    // Wait for a pause in typing so we don't send a request per keystroke.
    const timer = setTimeout(() => {
      setStatus('loading')
      searchPlaces(query, { near, signal: ctrl.signal })
        .then((found) => {
          setResults(found)
          setActive(-1)
          setStatus('done')
        })
        .catch((e: unknown) => {
          if ((e as Error).name !== 'AbortError') setStatus('error')
        })
    }, 450)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
    // near is a fresh array each render; its values only matter when the query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, online])

  function pick(place: Place) {
    typed.current = false
    onPick(place)
    setOpen(false)
    setResults([])
    setStatus('idle')
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (a + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (a <= 0 ? results.length - 1 : a - 1))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(results[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && results.length > 0

  return (
    <div className="place-field">
      <label>
        <span>Name or place</span>
        <input
          value={title}
          onChange={(e) => {
            typed.current = true
            setOpen(true)
            onTitle(e.target.value)
          }}
          onKeyDown={onKey}
          onFocus={() => setOpen(true)}
          // Delay so a click on a suggestion lands before the list closes.
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search a place, or type anything"
          autoFocus
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        />
      </label>

      {showList && (
        <ul className="suggestions" id={listId} role="listbox">
          {results.map((r, i) => (
            <li
              key={`${r.name}|${r.address}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(r)}
            >
              <span className="s-name">{r.name}</span>
              {r.address && <span className="s-addr">{r.address}</span>}
            </li>
          ))}
        </ul>
      )}

      <p className="place-status">
        {pin ? (
          <>
            <span className="pinned">📍 {pin.address || 'Pinned on the map'}</span>
            <button type="button" className="link" onClick={onUnpin}>
              Remove pin
            </button>
          </>
        ) : !online ? (
          "Offline: place search needs a connection. You can still save this stop and pin it later."
        ) : status === 'loading' ? (
          'Searching places…'
        ) : status === 'error' ? (
          "Couldn't reach place search. You can still save the stop without a pin."
        ) : status === 'done' && results.length === 0 ? (
          'No matching places. It will be saved without a map pin.'
        ) : (
          'Pick a suggestion to pin it on the map.'
        )}
      </p>
    </div>
  )
}
