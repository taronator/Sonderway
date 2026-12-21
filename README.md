# Sonderway

Wanderlog but improved: a trip planner that keeps working when the signal drops.

## What works today

- Create trips (name, destination, start/end dates), edit them, and delete them.
  Changing a trip's dates keeps each stop on its day number; stops on days that
  no longer exist move to Ideas.
- Open a trip to plan it day by day: add stops (place, food, activity, stay, transport)
  with an optional time and notes, edit them, move them between days, or park them in Ideas.
- Map beside the plan: search real places while adding a stop to pin it. Pins are numbered
  and colored by day, with a line through each day's stops; click a pin or a stop to jump
  between them. On phones the map sits above the plan and can be hidden.
  Map areas you've viewed are cached for offline use.
- Everything is saved on the device in IndexedDB, so it works with no connection.
- Installable app (PWA) with a service worker that caches the app, so it opens offline after the first visit.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (no offline caching in dev)
npm run build && npm run preview   # http://localhost:4173 (offline caching on)
```

To test offline: open the preview URL in Chrome, reload once, then turn on
DevTools → Network → Offline and reload again.

## Stack

React + TypeScript + Vite, [Dexie](https://dexie.org) for IndexedDB, `vite-plugin-pwa` for the service worker.
Maps: [MapLibre GL JS](https://maplibre.org) with free [OpenFreeMap](https://openfreemap.org) tiles,
and place search from [Photon](https://photon.komoot.io). None of them need an API key.

## Code map

- `src/db.ts`: trips and stops, and the local database
- `src/App.tsx`: header and page switching (`src/useRoute.ts`, hash URLs like `#/trip/<id>`)
- `src/components/TripList.tsx`, `TripCard.tsx`: the trip list
- `src/components/TripForm.tsx`: create / edit trip form
- `src/components/TripPage.tsx`, `DaySection.tsx`, `ItemForm.tsx`: the day-by-day plan
- `src/components/TripMap.tsx`, `PlaceField.tsx`, `src/geocode.ts`: the map and place search
- `src/dates.ts`: date and time formatting

## Next up

- Flights: airline, flight number, departure/arrival airports and times, confirmation code;
  shown on the right days (and as a line on the map between airports)
- Hotels: name and address (pinned on the map), check-in/check-out dates and times,
  confirmation number; shown across every night of the stay
- Accounts and sign-in (Supabase), then syncing trips across devices
