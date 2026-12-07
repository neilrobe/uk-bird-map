// gbif.js — GBIF (Global Biodiversity Information Facility). Free, no key.
// Used for:
//   - when a species is recorded in the chosen region, by month (and the year range)
//   - a heat map of every record of the species (map tiles)
//   - the full eBird archive at a hotspot (GBIF holds eBird's yearly data
//     export, tagged with the hotspot ID), to find "last seen" dates older
//     than the hotspot's recent checklists

import { kv } from './store.js';
import { REGION } from './region.js';

const API = 'https://api.gbif.org/v1/';
const GADM = REGION.gbif; // GADM id of the chosen region (GBR = whole UK)
const EBIRD_DATASET = '4fa7b334-ce0d-4e88-aaae-2e0c138d049e'; // EOD – eBird Observation Dataset
const MONTHS_TTL = 30 * 24 * 60 * 60 * 1000;
const ARCHIVE_TTL = 30 * 24 * 60 * 60 * 1000;
export const MAX_ARCHIVE_LOOKUPS = 40;

export class GbifError extends Error {}

async function apiGet(path, params) {
  let res;
  try {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) for (const item of Array.isArray(v) ? v : [v]) qs.append(k, String(item));
    res = await fetch(API + path + '?' + qs);
  } catch {
    throw new GbifError(navigator.onLine === false ? 'Offline: GBIF not available.' : 'Couldn\'t reach GBIF.');
  }
  if (!res.ok) throw new GbifError(`GBIF returned an error (${res.status}).`);
  return res.json();
}

async function cached(key, ttl, fetcher) {
  const hit = await kv.get(key).catch(() => undefined);
  if (hit && Date.now() - hit.fetchedAt < ttl) return hit.data;
  const data = await fetcher();
  await kv.set(key, { fetchedAt: Date.now(), data }).catch(() => {});
  return data;
}

// Scientific name -> GBIF species key (cached for good).
export async function speciesKey(sci) {
  const key = 'gbif:key:' + sci.toLowerCase();
  const hit = await kv.get(key).catch(() => undefined);
  if (hit !== undefined) return hit;
  const m = await apiGet('species/match', { name: sci, class: 'Aves' });
  const k = m && m.matchType !== 'NONE' && m.classKey === 212 ? (m.speciesKey || m.usageKey || null) : null;
  await kv.set(key, k).catch(() => {});
  return k;
}

// Records in the region per month: { key, total, months: [12 counts], firstYear, lastYear }
export async function regionSeason(sci) {
  return cached(`gbif:season:v3:${GADM}:${sci.toLowerCase()}`, MONTHS_TTL, async () => {
    const key = await speciesKey(sci);
    if (!key) return null;
    const data = await apiGet('occurrence/search', {
      taxonKey: key, gadmGid: GADM, limit: 0, facet: ['month', 'year'],
      'month.facetLimit': 12, 'year.facetLimit': 300,
    });
    const months = Array(12).fill(0);
    let firstYear = null; let lastYear = null;
    for (const f of data.facets || []) {
      for (const c of f.counts) {
        const n = Number(c.name);
        if (f.field === 'MONTH' && n >= 1 && n <= 12) months[n - 1] = c.count;
        if (f.field === 'YEAR') {
          if (!firstYear || n < firstYear) firstYear = n;
          if (!lastYear || n > lastYear) lastYear = n;
        }
      }
    }
    return { key, total: data.count || 0, months, firstYear, lastYear };
  });
}

// Heat-map tile URL for a species (density of all GBIF records).
export const heatTileUrl = (key) => `https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}@1x.png?taxonKey=${key}&style=orangeHeat.point`;

// Latest year and month a species appears in the eBird archive for a hotspot.
// Returns { year, month } or null.
export async function archiveLastSeen(locId, sci) {
  return cached(`gbif:arch:${locId}:${sci.toLowerCase()}`, ARCHIVE_TTL, async () => {
    const key = await speciesKey(sci);
    if (!key) return null;
    const base = { datasetKey: EBIRD_DATASET, locality: locId, speciesKey: key, limit: 0 };
    const years = await apiGet('occurrence/search', { ...base, facet: 'year', facetLimit: 200 });
    const ys = (years.facets?.[0]?.counts || []).map((c) => Number(c.name)).filter(Boolean);
    if (!ys.length) return null;
    const year = Math.max(...ys);
    const months = await apiGet('occurrence/search', { ...base, year, facet: 'month', facetLimit: 12 });
    const ms = (months.facets?.[0]?.counts || []).map((c) => Number(c.name)).filter(Boolean);
    return { year, month: ms.length ? Math.max(...ms) : null };
  });
}
