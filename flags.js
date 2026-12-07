// flags.js — flag hotspots where a chosen bird has been seen recently.
//
//   "Seen at least once in the last z days" uses eBird's latest-sighting-per-place
//   list (one quick request, works for the whole UK, z up to 30).
//   "Seen on at least y days in the last z days" downloads every sighting for
//   each day in one nation and counts the days the bird was reported at each
//   hotspot. Days are saved, so later checks only fetch the newest ones.
//
// Sightings logged at a personal location can count towards the nearest
// hotspot within `nearbyKm` (0 = only sightings logged at the hotspot itself).

import * as ebird from './ebird.js';

export const MAX_DAYS = 30;

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The last `n` calendar days, today first.
export function lastDays(n) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < n; i++) { out.push(isoDay(d)); d.setDate(d.getDate() - 1); }
  return out;
}

// Finds the nearest hotspot to a point, within maxKm. Grid of ~2 km cells.
function nearestFinder(hotspots, maxKm) {
  const CELL = 0.02;
  const grid = new Map();
  const key = (a, b) => `${a},${b}`;
  for (const h of hotspots) {
    const k = key(Math.floor(h.lat / CELL), Math.floor(h.lng / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(h);
  }
  return (lat, lng) => {
    if (!maxKm) return null;
    const ci = Math.floor(lat / CELL); const cj = Math.floor(lng / CELL);
    const reach = Math.ceil(maxKm / 1.1) + 1; // cells are ≥1.1 km tall/wide at UK latitudes
    let best = null; let bestKm = maxKm;
    for (let i = ci - reach; i <= ci + reach; i++) {
      for (let j = cj - reach; j <= cj + reach; j++) {
        for (const h of grid.get(key(i, j)) || []) {
          const km = distKm(lat, lng, h.lat, h.lng);
          if (km <= bestKm) { best = h; bestKm = km; }
        }
      }
    }
    return best;
  };
}

function distKm(lat1, lng1, lat2, lng2) {
  const R = 6371; const toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR; const dLng = (lng2 - lng1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// flag: { code, com, minDays, days, area, nearbyKm }
// Returns { hits: [{ id, days, last, nearby }], fetchedDays, failedDays, checkedAt }
//   days   = number of distinct days seen (at least 1 for the quick check)
//   last   = latest date seen, 'YYYY-MM-DD'
//   nearby = true if only counted via a personal location close by
export async function computeFlag(flag, hotspots, onProgress = () => {}) {
  const byId = new Map(hotspots.map((h) => [h.id, h]));
  const nearest = nearestFinder(hotspots, flag.nearbyKm);
  const tally = new Map(); // hotspot id -> { dates: Set, own: bool }

  const add = (locId, lat, lng, date) => {
    let h = byId.get(locId);
    let own = true;
    if (!h) { h = nearest(lat, lng); own = false; }
    if (!h) return;
    let t = tally.get(h.id);
    if (!t) { t = { dates: new Set(), own: false }; tally.set(h.id, t); }
    t.dates.add(date);
    if (own) t.own = true;
  };

  let failedDays = 0;
  if (flag.minDays <= 1) {
    onProgress(0, 1);
    const { obs } = await ebird.getSpeciesRecent(flag.code, Math.min(flag.days, MAX_DAYS), flag.area);
    for (const o of obs) if (o.locId && o.date) add(o.locId, o.lat, o.lng, String(o.date).slice(0, 10));
    onProgress(1, 1);
  } else {
    const dates = lastDays(Math.min(flag.days, MAX_DAYS));
    let done = 0;
    let nextIdx = 0;
    let firstError = null;
    const worker = async () => {
      while (nextIdx < dates.length) {
        const date = dates[nextIdx++];
        try {
          const day = await ebird.getDay(flag.area, date);
          for (const i of day.sp[flag.code] || []) {
            const [locId, lat, lng] = day.locs[i];
            add(locId, lat, lng, date);
          }
        } catch (err) {
          failedDays++;
          firstError ||= err;
        }
        onProgress(++done, dates.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    // If nothing at all could be fetched, report the reason rather than "no hotspots".
    if (failedDays === dates.length && firstError) throw firstError;
    ebird.pruneDays().catch(() => {});
  }

  const hits = [...tally.entries()]
    .map(([id, t]) => ({ id, days: t.dates.size, last: [...t.dates].sort().pop(), nearby: !t.own }))
    .filter((x) => x.days >= Math.max(1, flag.minDays))
    .sort((a, b) => b.days - a.days || b.last.localeCompare(a.last));
  return { hits, failedDays, checkedAt: Date.now() };
}
