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
- Plan the route, not just the list:
  - Reorder stops with ↑ ↓. A stop with a time slots in where its time fits; a ⚠ marks a time
    that's earlier than a stop above it.
  - Between each pair of pinned stops: how long it takes and how far, walking for short hops
    (under 1 km) and by the trip's mode (transit, walk or drive) for longer ones. Walking and
    driving use real street routes from OpenStreetMap (FOSSGIS OSRM), saved on the device so they
    show offline; transit is an estimate. Each day shows its total travel time.
  - **Optimize route** reorders a day to cut travel: the first stop stays first (your hotel), and
    a stay at the end stays last. You see the new order and the distance saved before applying it.
  - **Directions** on each hop opens Naver Map (phones) or KakaoMap in Korea, where Google Maps
    can't do walking or driving directions, and Google Maps elsewhere.
- **Save map offline** downloads the map around a trip's stops so it works with no signal
  (in the installed app; dev mode has no service worker).
- **Export trip** / **Back up all trips** save a .json file; **Import a backup** restores it.
  Importing a trip that's already on the device replaces it rather than duplicating it.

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
- `src/routing.ts`: travel times, street routes (cached), the day optimizer, directions links
- `src/backup.ts`: export / import
- `src/offlineMap.ts`, `src/components/SaveMapOffline.tsx`: saving map tiles for offline use

## Next up

- Flights: airline, flight number, departure/arrival airports and times, confirmation code;
  shown on the right days (and as a line on the map between airports)
- Hotels: name and address (pinned on the map), check-in/check-out dates and times,
  confirmation number; shown across every night of the stay
- Accounts and sign-in (Supabase), then syncing trips across devices
