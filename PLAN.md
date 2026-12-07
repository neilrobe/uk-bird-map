# Scotland Bird Photography Map — PLAN (v1)

## Goal
A Google-Maps-style map of Scotland that I can open on my PC and install on my phone with a home-screen icon. It shows:
1. **eBird hotspots** for Scotland (region `GB-SCT`), loaded live from the eBird API. This is most of the data.
2. **My own photography spots**, which I add on the map. These are few, but they're mine.

## Decisions so far
| Topic | Decision |
|---|---|
| Architecture | **Option A**: a static web app that can be installed on the phone (a PWA), hosted free on **GitHub Pages**. Everything runs in the browser on each device. No server of our own. |
| Accounts | GitHub, plus an eBird API key. No accounts needed for maps or search. |
| eBird key | Typed into the app's **Settings** screen on each device and stored only in that browser. Never in the code, git or this repo. |
| My spots | Stored in the browser on each device, with **Export/Import** of `spots.json`. The data is designed so that **syncing can be added later** (§6). |
| Adding a spot | An "+ Add spot" button, or right-click (PC) / long-press (phone). A plain click just moves the map. |
| Best time | Tick months Jan–Dec. Spring/Summer/Autumn/Winter buttons are shortcuts that tick three months. |
| Best light | Morning / Evening / Both / Any |
| Rating | 1–5 stars (how good the spot is for photography) |
| Base maps | OpenStreetMap (default), plus satellite (Esri World Imagery, with the required credit) |
| Nests | There is **no nest field**. The Schedule 1 warning and word blocking are put off for now and may be revisited later. If nest data is ever added, it should stay private. |

---

## 1. File layout (git repository)
```
bird-map/
├── index.html            # page structure
├── app.css               # Google-Maps-style look
├── app.js                # map, layers, interface
├── store.js              # where spots are stored (local now, sync later; see §6)
├── ebird.js              # eBird calls and caching
├── sw.js                 # service worker: makes updates and offline use work
├── manifest.webmanifest  # app name, icon and colours for "Add to Home screen"
├── icons/                # app icons (192, 512, maskable)
├── README.md             # setup, getting a key, installing on the phone
├── .gitignore            # *.local.*, spots*.json, .env, etc.
└── PLAN.md
```
No build step and nothing to install. Leaflet 1.9.4 and Leaflet.markercluster 1.5.3 are copied into `vendor/` (rather than loaded from a CDN) so the app works fully offline.
Never committed: the API key and any `spots.json`. The repository can be public, which free GitHub Pages
requires, because nothing private is in it.

## 2. Opening it and staying up to date
- **App code:** the service worker checks for a newer version each time the app opens. When there is one, a small
  "Updated — tap to reload" banner appears. It also works fully offline once installed.
- **eBird hotspots:** saved on the device (IndexedDB) and fetched again in the background when the saved copy is **more than 24 hours old**,
  or when I tap "Refresh" in Settings. While it refreshes, the saved copy shows instantly.
- **Map tiles:** tiles I've already viewed are kept for offline use, up to a size limit (about 50 MB). We don't download whole areas in advance,
  because OpenStreetMap's tile usage policy forbids that.
- **Installing on the phone:** open the GitHub Pages address, then use "Add to Home screen". The README has the exact steps for Android and iPhone.

## 3. The map (Google-Maps feel)
- Full-screen Leaflet map. Starts centred on Scotland (about 57.0, -4.2, zoom 7), with a soft limit so it can't be panned far away.
- Zoom with the scroll wheel, pinch, double-click or the +/- buttons (bottom-right). Drag to move around.
- **Search box** floating at the top-left, using Nominatim and limited to Scotland. It waits between keystrokes and makes at most one request per second,
  as their policy requires.
- A **layers** button: choose Map or Satellite, and switch eBird hotspots and My spots on or off.
- A **locate me** button that uses the device's location.
- **Detail panel**: slides in from the left on the PC, and is a bottom sheet you drag up on the phone.
- Markers: eBird hotspots are small teal dots that **cluster** when zoomed out. My spots are camera pins coloured by rating.

## 3b. Rightmove-style hotspots (added after the first draft)
- When zoomed in (zoom 10+), **every eBird hotspot gets its own label pin** showing its species count (e.g. `142 sp`),
  like the prices on Rightmove's houses. When zoomed out, nearby pins are grouped into numbered circles.
- Pin colours: **teal** = not looked at yet, **faded teal** = already viewed, **gold with ★ rating** = reviewed by me,
  **dark** = selected or hovered.
- A **List** chip opens a list of everything in the current map view (like Rightmove's results list). It can be sorted by
  most species, my rating, recently birded, or name. Hovering a row highlights its pin, and clicking opens the details with "‹ Back to list".
- **Each hotspot can be reviewed individually**. A review uses the same fields as a spot (rating, species, months, light, hide,
  access notes) and is stored as a spot linked to the hotspot (`ebirdLocId`). It shows as a "Your review" card on the hotspot and turns its pin gold.

## 3c. Birds at each hotspot (with photos)
- The hotspot panel has a **Birds here** section with two tabs:
  - **Last 30 days**: `GET /v2/data/obs/{locId}/recent?back=30&sppLocale=en_UK`, giving the latest sighting of each species, how many were seen, and the date.
  - **All recorded**: `GET /v2/product/spplist/{locId}`, with names from `GET /v2/ref/taxonomy/ebird?species=…&locale=en_UK`.
    Only true species are shown ("gull sp." and hybrids are left out), in field-guide (taxonomic) order, with a filter box.
- **Photos:** eBird's API has no images, so each species' lead image comes from Wikipedia (50 scientific names per
  request through the Wikipedia API). Tapping a photo opens the Wikipedia article (where the photo credit and licence are). Tapping a name opens eBird's species page.
- Caching: species lists for 7 days, recent sightings for 3 hours, names indefinitely, photo addresses for 30 days. Photos you've viewed are kept offline.
- When reviewing a hotspot, the species field suggests birds from that hotspot's list.

## 3d. Bird search, iNaturalist and photos
- **Bird search:** the search bar matches bird names from eBird's list of species recorded in Scotland (`/product/spplist/GB-SCT`).
  It allows for spelling mistakes (edit distance plus word-by-word matching) and knows some Scottish names (bonxie, tystie, sea eagle…).
  When nothing matches closely, the suggestions appear under **"Did you mean…"**.
- **One bird's recent sightings:** eBird `/data/obs/GB-SCT/recent/{species}` (the latest sighting at each location in the last 30 days) plus
  iNaturalist (the 60 latest observations in Scotland). Shown as a list and on the map, with a **source label on every sighting** and a filter for All / eBird / iNaturalist.
  Hotspot pins are dimmed while this view is open.
- **Hotspot bird list:** eBird and iNaturalist (within 1.5 km) are merged per species, and each row shows which source(s) it came from.
  iNaturalist sightings with blurred locations (sensitive species) are left out near hotspots and marked "approx. location" elsewhere.
- **Photo strip** (like Google Maps) on every hotspot and spot, **birds only**: your own photos (resized and stored in IndexedDB on the device, not exported)
  and openly licensed iNaturalist bird photos taken within 1.5 km. Each photo shows its source and credit, and opens in a full-screen viewer.
  (Wikimedia Commons place photos were tried and then removed at the user's request.)

## 3e. Identification notes ("what to look for")
- The bird panel has two tabs: **Identification** and **Recent sightings**. Opened from a hotspot list it starts on Identification; from search, on sightings.
- Source: the species' English Wikipedia article (TextExtracts API). The Description/Identification sections are split into sentences;
  length, wingspan and weight are pulled out with patterns, and the sentences are grouped (juvenile & immature, male vs female, seasonal plumage,
  female, male, in flight, similar species, voice, appearance). Sentences that only give size numbers are left out, since those show as key facts.
- Global conservation status (IUCN) from Wikidata (P141). Text credited CC BY-SA with a link to the article. Cached 30 days.
- The grouping is picked out automatically, so the panel links to the full article for detail.

## 3f. Identification in bird lists, and dark mode
- Each row in a hotspot's bird list shows **length · wingspan · weight** as it scrolls into view (Wikipedia, two requests at a time, cached),
  and an **ID notes** button expands compact notes (key facts plus up to two sentences per group) inside the list.
- **Dark mode:** ☰ → Appearance → Auto / Light / Dark (saved per device). All colours are variables switched by `html.dark`; a small inline
  script applies the saved choice before the first paint. The OpenStreetMap tiles are darkened with a CSS filter; satellite is unchanged.

## 3g. Last recorded date per bird
- In *All recorded*, each eBird label shows **"last seen <date>"** (year added when it's not this year). eBird's API only gives dates
  for 30 days, so the app reads the hotspot's checklists newest first (`/product/lists/{locId}`, then `/product/checklist/view/{subId}`),
  two at a time, until every species has a date or 60 checklists have been read. Subspecies forms count towards their species.
  Each checklist is fetched once and cached for good; the result per hotspot is cached for 12 hours. Species not found say
  "not seen since <oldest checklist checked>" (or "not seen recently" when every available checklist was read).
- The iNaturalist label shows the latest date among the 200 most recent bird observations within 1.5 km.

## 3h. GBIF and NBN Atlas
- **NBN Atlas** (`records-ws.nbnatlas.org`, no key): a third source in hotspot bird lists (species facet and latest records within 1.5 km,
  with "last <date>"), and NBN records in a bird's Scotland sightings (`fq=state:Scotland`). Records NBN blurs for sensitive species
  (`sensitive:generalised`) are excluded near spots and flagged "approx. location" elsewhere.
- **GBIF** (`api.gbif.org`, no key):
  - "When it's recorded in Scotland": a 12-month bar chart (`gadmGid=GBR.3_1`, month facet) with the busiest months and the year range.
  - A heat map of all records of the species (`/v2/map/occurrence/density`, orangeHeat) while a bird's sightings are shown; it can be turned off.
  - Older "last seen" dates: GBIF holds eBird's yearly archive (dataset EOD) tagged with the hotspot ID (`locality=L…`), so species not
    found in the recent checklists get a year and month from there (up to 40 per spot, cached 30 days).

## 3i. Male / female / juvenile photos (per species, in the ID notes)
- iNaturalist observers tag photos with **Sex** (term 9: female 10, male 11) and **Life Stage** (term 1: adult 2, juvenile 8). For each species
  the app asks for the most-liked, research-grade, openly licensed photos with each tag (three requests, cached 30 days).
- Photos tagged as dead (17|19), eggs (1|7) or nests/construction (22|35) are skipped, as are male/female photos tagged juvenile.
- Shown as three cards (Adult male, Adult female, Juvenile) on the Identification tab and, smaller, in the ID notes inside a spot's bird
  list. Tapping a card opens the viewer with up to six photos and their credits. These are reference photos for the species, not photos from that spot.

## 3j. Birds in an area (a town, a loch, or a circle)
- Place search asks Nominatim for boundaries (`polygon_geojson`). Most Scottish towns/villages are only points in OpenStreetMap, so they
  become a circle sized by place type (city 4 km, town 2 km, village 1 km, hamlet 500 m), adjustable 500 m–5 km. Lochs, parks, reserves
  and council areas use their real boundary (simplified to ≤ 80 points). Long-press/right-click → "Birds within 1 km of here".
- **Last 30 days:** eBird recent sightings around the centre (including personal locations), trimmed to the area, plus the recent lists
  of up to 12 eBird hotspots inside it; iNaturalist (bounding box, trimmed); NBN (exact shape).
- **All recorded:** species lists of eBird hotspots inside, iNaturalist's latest 400 observations (trimmed), and NBN's all-years species
  list for the exact shape, with latest dates.
- Accuracy: only records placed inside count. Blurred sensitive records and NBN records less precise than ~750 m are left out.
- Fix found while building this: the icon rule `svg { width: 24px }` was shrinking Leaflet's vector layer (area outline, locate circle).

## 4. eBird hotspots layer
- `GET https://api.ebird.org/v2/ref/hotspot/GB-SCT?fmt=json`, with the `X-eBirdApiToken` header, called straight from the browser.
- Popup: name, number of species recorded, date of the latest observation, a link to the eBird hotspot page, and
  **"Review this spot"** (see §3b).
- With no key set, a friendly prompt links to Settings. If the call fails, the saved copy is used and a short message (toast) explains why.
- **Step 1 of the build checks** that eBird accepts calls from a browser on another site (CORS). If it doesn't, the fallback is a tiny Cloudflare Worker that only
  passes the call on to eBird. That worker would also be the start of sync.

## 5. My spots
**Fields**
| Field | Type |
|---|---|
| `name` | text, required |
| `species` | list of tags (type and press Enter) |
| `months` | a list of 1–12; the season buttons are shortcuts |
| `light` | `morning` / `evening` / `both` / `any` |
| `hide` | yes / no |
| `access` | free text (access and parking notes) |
| `rating` | 1–5 |
| `lat`, `lng` | from the map, rounded to 5 decimal places |
| `ebirdLocId` | filled in when the spot was created from a hotspot |

**Actions:** add, view, edit, drag to move, delete. Filters: minimum rating, month (e.g. "good in May"), light, hide.
**Export** downloads `spots.json`. **Import** merges a file using the rules in §6, so moving data between PC and phone is safe.

## 6. Designed for syncing later
Spots are small and few, so syncing is simple. A few rules now make it painless to add later:
- Every spot has an **`id` (a random unique ID)**, plus `createdAt` and `updatedAt` timestamps, and a `deviceId`.
- **Deleting doesn't erase a spot straight away:** it sets `deleted: true` (a "tombstone"). That way other devices learn about the deletion.
- **Merge rule** (used by Import now, and by sync later): for each `id`, keep whichever copy has the newest `updatedAt`.
- The rest of the app only talks to spots through one small interface in `store.js`:
  `list()`, `get(id)`, `put(spot)`, `remove(id)`, `exportAll()`, `importMerge(spots)`.
  Today it's backed by IndexedDB. Later, a sync version adds pushing and pulling to a free backend
  (Cloudflare Worker + KV, or a private GitHub Gist) without changing the interface.
- The file has a version number (`{ "schemaVersion": 1, "spots": [...] }`), so the format can change later and old files still load.

## 7. Build steps
1. Set up the repository: `.gitignore`, README, manifest, icons. Check whether eBird allows browser calls (CORS) using your key.
2. Map basics: full-screen Leaflet, OSM and satellite layers, centred on Scotland, the controls, the Google-style look, layout for PC and phone.
3. Settings screen (eBird key, refreshing hotspots, export/import) and `ebird.js` with the 24-hour cache.
4. eBird layer with clustering and popups.
5. `store.js` (IndexedDB, IDs, tombstones, merging) and the spot form, adding (button, right-click, long-press), editing, dragging, deleting.
6. Filters, search, locate me.
7. Service worker: caches the app files, the update banner, tile caching with a size limit, offline behaviour.
8. Testing in a headless browser: page loads centred on Scotland; adding, editing and deleting spots survives a reload;
   export, then import into a fresh browser, merges correctly; the app works sensibly with no key or when offline; screenshots at PC and phone sizes.
9. Deploy to GitHub Pages, then install on the phone using the README.

## 8. Later (not v1)
Syncing between devices; recent eBird sightings at a hotspot; species name suggestions from the eBird taxonomy;
sunrise/sunset and golden-hour direction; tides; photos on spots; nest handling (private only), if wanted.
