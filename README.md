# UK Bird Map

A Google-Maps-style map of bird photography spots across the UK, based on
[Scotland Bird Map](https://github.com/martanaven/scotland-bird-map). It shows:

- **eBird hotspots** for the whole UK (or just England, Scotland, Wales or Northern Ireland), loaded from the eBird API. Each one is shown as its own label pin, like houses on Rightmove, and can be reviewed individually.
- **Your own photo spots**, with species, best months, best light, whether there's a hide, access and parking notes, and a 1–5 star rating.
- **Rare and unusual birds** reported to eBird in the last 1–14 days, on the map and in a list.
- **The light at every spot**: golden hours, sunrise and sunset times and directions, for any day.

## What's new compared with the Scotland version
| Change | Details |
|---|---|
| Whole UK, or one nation | ☰ → **Region**: United Kingdom (default), England, Scotland, Wales or Northern Ireland. Hotspots, bird search, rare birds, sightings and the monthly chart all follow it. Switching reloads the app; your spots are untouched. One nation loads quicker on older phones |
| Hotspot filters | **Filters** → *Species recorded* (50+, 100+…) and *Last birded* (week, month, year). With ~25,000 UK hotspots this keeps the map readable. Hotspots you've reviewed always show |
| Rare birds | The **Rare birds** chip (with today's species count). eBird's "notable" reports: birds its regional filters flag as unusual for the place or season. Today / 3 / 7 / 14 days, *Confirmed only* option, each place marked Confirmed or Unconfirmed. Tap a bird to see its places; **More about** opens the usual bird page |
| Light for photography | A **Light** card on every hotspot and spot: morning and evening golden hour, blue hour, sunrise and sunset with compass direction, how high the sun gets, and a compass drawing of the sun's path. Step through days with ‹ ›. If your review says *Best light: morning/evening*, that golden hour is highlighted. Worked out on the device, so it works offline |
| Flag hotspots for a bird | On a bird's **Recent sightings** tab: *Seen on at least [y] days in the last [z] days* (z up to 30). "1 day" is one quick request and works UK-wide. 2+ days counts the days the bird was reported at each hotspot, one nation at a time: the first check downloads a day's eBird sightings per day, which are saved for reuse by any bird (only new days are fetched later). Optionally counts sightings logged within 1 km of a hotspot. Flagged pins turn red with a day count, clusters holding them get a red ring, a chip lists them, and *Show only these hotspots* hides the rest. The flag stays on and re-checks every 3 hours while the app is open |
| Search | More everyday and regional bird names (robin, yaffle, hedge sparrow, cuddy duck…) |

It's a website you can install like an app (a PWA). It runs entirely in your browser, works offline once installed,
and picks up new versions automatically.

## Privacy
- **Your eBird API key** is typed into the app's Settings screen and stored only in that browser. It's never in this repository
  and is only ever sent to eBird.
- **Your spots** are stored in the browser on each device. Nothing is uploaded. Use **Export / Import** in Settings to
  copy them between devices or to keep backups.

## Getting started

### 1. Get an eBird API key
1. Sign in at [ebird.org](https://ebird.org) (it's a free Cornell Lab account).
2. Go to [ebird.org/api/keygen](https://ebird.org/api/keygen) and request a key. It's shown straight away.

### 2. Open the app
Open the address where you've published it (see *Hosting on GitHub Pages* below).
Tap **☰** (top left) → **eBird API key** → paste the key → **Save**. The hotspots load within a few seconds.

### 3. Put it on your phone's home screen
- **Android (Chrome):** open the address above → **⋮** menu → **Add to Home screen** (or **Install app**).
- **iPhone (Safari):** open the address above → **Share** → **Add to Home Screen**.

Then open it from the new icon and enter your API key once on that device too.

## Using it
| To… | Do this |
|---|---|
| Move / zoom | Drag; scroll wheel, pinch, double-click or the +/- buttons |
| Add a spot | **Add spot** button, then tap the map. Or right-click (PC) / long-press (phone) → *Add photo spot here* |
| Browse hotspots like Rightmove | Zoom in: each hotspot shows its species count. Teal = new, faded = viewed, gold ★ = reviewed by you |
| See a list of what's in view | **List** chip (sort by species, your rating, recently birded or name) |
| See the birds at a hotspot | Tap it → **Birds here**: *Last 30 days* or *All recorded*, combining eBird, iNaturalist and NBN Atlas records within 1.5 km. Each bird is labelled with the source(s) it came from, and in *All recorded* with when it was **last seen** there (older eBird dates come from eBird's archive on GBIF) |
| See what birds are in an area | Search a place (e.g. *Bearsden*), tap it → **Birds in this area**. Uses the place's boundary where OpenStreetMap has one (lochs, parks, council areas), otherwise a circle you can set to 500 m–5 km. Or long-press/right-click anywhere → *Birds within 1 km of here* |
| Find where a bird was seen recently | Type its name in the search bar (spelling doesn't need to be exact: "ospry" offers *Did you mean… Osprey*). Pick it to see recent sightings across your region from eBird, iNaturalist and NBN, listed and on the map |
| See bird photos from a spot | The photo strip at the top of any hotspot or spot: your own photos plus bird photos taken nearby from iNaturalist. Tap to view full screen |
| Add your own photos | **Add photos** in the strip (camera or gallery). Stored only on that device, not included in Export |
| See when a bird is around | Its **Identification** tab starts with a month-by-month chart of records in your region (GBIF), and its sightings view shows a heat map of where it's usually recorded |
| See what males, females and juveniles look like | In the ID notes (bird page or a spot's list): three photo cards, **Adult male · Adult female · Juvenile**, from iNaturalist photos that observers tagged that way. Tap a card for more photos with credits |
| Learn what to look for | In a hotspot's bird list each bird shows its length and wingspan; tap **ID notes** to expand plumage, juvenile, flight and similar-species notes in place. Or tap the bird's name → **Identification**: length, wingspan, weight, global status, and notes grouped as appearance, male vs female, juvenile & immature, seasonal plumage, in flight, similar species and voice (from Wikipedia) |
| Review a hotspot | Tap it → **Review this spot** (rating, species, months, light, hide, access notes) |
| Edit / move / delete | Tap your spot → **Edit** (drag the blue pin to move it) or **Delete** (can be undone) |
| Search | Type to find your spots and hotspots instantly; press Enter to search place names |
| Satellite view | The square button bottom-left |
| Dark mode | ☰ → **Appearance**: Auto (follows your device), Light or Dark. Dark also darkens the street map |
| Show only some spots | The **Filters** chip (rating, month, light, hide) |
| Copy spots to another device | ☰ → **Export** on one device, **Import** on the other (it merges, newest version wins) |

## Hosting on GitHub Pages
1. Push this repository to GitHub.
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)` → **Save**.
3. About a minute later the site is live at `https://<username>.github.io/<repo-name>/`.

Every push to `main` goes live in about a minute. Installed apps notice the change the next time they open
and show a "new version available" banner.

## Running it locally (optional)
Any static file server works, for example:
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## How it's built
Plain HTML, CSS and JavaScript (ES modules), with no build step. [Leaflet](https://leafletjs.com) 1.9.4 and
Leaflet.markercluster 1.5.3 are copied into `vendor/` so the app works offline.

| File | Purpose |
|---|---|
| `index.html`, `app.css`, `app.js` | Page, styling and interface |
| `region.js` | The regions (UK and each nation) and each data source's code for them |
| `flags.js` | Counts the days a bird was seen at each hotspot, for flagging |
| `sun.js`, `sunpanel.js` | Sun position, golden and blue hours; the Light card |
| `store.js` | Spot storage (IndexedDB). Every spot has an id, timestamps and deletion records, so syncing can be added later |
| `ebird.js` | eBird API: hotspots (cached 24 h), species lists (7 days), recent sightings (3 h), rare birds (30 min), whole days of sightings for counting (kept 40 days), British English names |
| `photos.js` | Bird photos: each species' lead image from Wikipedia, looked up by scientific name and cached |
| `inat.js` | iNaturalist API (no key): sightings near a spot, species counts, one species across the region, photos |
| `birdsearch.js` | Forgiving bird-name search (spelling mistakes, Scottish names like "bonxie") |
| `birdinfo.js` | Identification notes: pulls size and plumage details from the species' Wikipedia article; IUCN status from Wikidata |
| `area.js` | Area shapes: OpenStreetMap boundaries (simplified) or circles; point-in-area tests |
| `gbif.js` | GBIF: records per month in the region, heat-map tiles, and eBird's archive per hotspot for older last-seen dates |
| `nbn.js` | NBN Atlas: UK records near a spot and across the region; blurred sensitive records excluded near spots |
| `sitephotos.js` | Bird photo strip and full-screen viewer: your photos (IndexedDB) and iNaturalist |
| `sw.js` | Service worker: offline use, update checks, caching of map tiles you've viewed |
| `manifest.webmanifest`, `icons/` | Home-screen app details |

## Credits
Based on the Scotland Bird Map by [martanaven](https://github.com/martanaven). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Satellite imagery © Esri, Maxar,
Earthstar Geographics and the GIS user community. Place search by [Nominatim](https://nominatim.org). Bird photos from [Wikipedia](https://en.wikipedia.org)/Wikimedia Commons under their individual licences (tap a photo to see its page). Hotspot and sighting data from
[eBird](https://ebird.org), Cornell Lab of Ornithology, [iNaturalist](https://www.inaturalist.org) (photos under their observers' licences), [NBN Atlas](https://nbnatlas.org) (records under their datasets' licences) and [GBIF](https://www.gbif.org).
