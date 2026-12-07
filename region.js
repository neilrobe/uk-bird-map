// region.js — which part of the UK the app covers.
//
// The whole UK is the default. Each nation can be picked instead (Settings →
// Region), which loads fewer hotspots and narrows searches, sightings and
// seasonal charts to that nation. Every data source reads its filter from here.

export const REGIONS = {
  GB: {
    name: 'United Kingdom', inName: 'the UK',
    ebird: 'GB',
    gbif: 'GBR',                  // GADM level-0 id
    nbn: 'state:(England OR Scotland OR Wales OR "Northern Ireland")',
    inat: 'United Kingdom',
    bbox: [49.8, -8.7, 60.9, 1.8], // [south, west, north, east]
    center: [54.6, -3.2], zoom: 6,
  },
  'GB-ENG': {
    name: 'England', inName: 'England',
    ebird: 'GB-ENG', gbif: 'GBR.1_1', nbn: 'state:England', inat: 'England',
    bbox: [49.8, -6.5, 55.9, 1.8], center: [52.8, -1.6], zoom: 7,
  },
  'GB-SCT': {
    name: 'Scotland', inName: 'Scotland',
    ebird: 'GB-SCT', gbif: 'GBR.3_1', nbn: 'state:Scotland', inat: 'Scotland',
    bbox: [54.6, -8.7, 60.9, -0.7], center: [57.0, -4.2], zoom: 7,
  },
  'GB-WLS': {
    name: 'Wales', inName: 'Wales',
    ebird: 'GB-WLS', gbif: 'GBR.4_1', nbn: 'state:Wales', inat: 'Wales',
    bbox: [51.3, -5.7, 53.5, -2.6], center: [52.4, -3.8], zoom: 8,
  },
  'GB-NIR': {
    name: 'Northern Ireland', inName: 'Northern Ireland',
    ebird: 'GB-NIR', gbif: 'GBR.2_1', nbn: 'state:"Northern Ireland"', inat: 'Northern Ireland',
    bbox: [53.9, -8.3, 55.4, -5.3], center: [54.65, -6.7], zoom: 8,
  },
};

// Everything the map may be panned to, whichever region is chosen.
export const UK_BOUNDS = [[47.5, -22], [63.5, 12]];

function saved() {
  try { return JSON.parse(localStorage.getItem('region') || 'null'); } catch { return null; }
}

export const REGION_ID = REGIONS[saved()] ? saved() : 'GB';
export const REGION = { id: REGION_ID, ...REGIONS[REGION_ID] };

// Switching region reloads the app, so every module starts from the new one.
export function setRegion(id) {
  if (!REGIONS[id]) return;
  try { localStorage.setItem('region', JSON.stringify(id)); } catch { /* storage blocked */ }
}

// Nominatim's viewbox: "west,north,east,south", padded a little.
export const nominatimViewbox = () => {
  const [s, w, n, e] = REGION.bbox;
  return [w - 0.3, n + 0.3, e + 0.3, s - 0.3].join(',');
};
