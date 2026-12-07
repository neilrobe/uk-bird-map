// nbn.js — NBN Atlas (UK National Biodiversity Network). Free, no key.
// UK records from county recorders, iRecord, wildlife trusts and others,
// many of which never reach eBird.
//
// NBN blurs ("generalises") sensitive species to a grid square. Those records
// are left out of "near this spot" results, because the blurred point may be
// km away, and are flagged as approximate elsewhere.

import { kv } from './store.js';
import { REGION } from './region.js';

const API = 'https://records-ws.nbnatlas.org/occurrences/search';
export const NEAR_RADIUS_KM = 1.5;
const NOT_BLURRED = '-sensitive:generalised';
const NEAR_TTL = 6 * 60 * 60 * 1000;
const COUNTS_TTL = 7 * 24 * 60 * 60 * 1000;
const SPECIES_TTL = 6 * 60 * 60 * 1000;

export class NbnError extends Error {}

async function search(params) {
  const qs = new URLSearchParams();
  qs.set('q', '*:*');
  for (const [k, v] of Object.entries(params)) {
    for (const item of Array.isArray(v) ? v : [v]) qs.append(k, String(item));
  }
  let res;
  try {
    res = await fetch(API + '?' + qs);
  } catch {
    throw new NbnError(navigator.onLine === false ? 'Offline: NBN Atlas not available.' : 'Couldn\'t reach NBN Atlas.');
  }
  if (!res.ok) throw new NbnError(`NBN Atlas returned an error (${res.status}).`);
  return res.json();
}

async function cached(key, ttl, fetcher) {
  const hit = await kv.get(key).catch(() => undefined);
  if (hit && Date.now() - hit.fetchedAt < ttl) return hit;
  try {
    const fresh = { fetchedAt: Date.now(), data: await fetcher() };
    await kv.set(key, fresh).catch(() => {});
    return fresh;
  } catch (err) {
    if (hit) return { ...hit, stale: true };
    throw err;
  }
}

const isoDate = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null);

function tidy(r) {
  const lat = Number(r.decimalLatitude);
  const lng = Number(r.decimalLongitude);
  if (!r.species || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    source: 'nbn',
    id: r.uuid,
    sci: r.species,
    com: r.vernacularName || '',
    date: isoDate(r.eventDate) || (r.year ? `${r.year}-${String(r.month || '01').padStart(2, '0')}-01` : null),
    dateIsMonth: !Number.isFinite(r.eventDate) && Boolean(r.year),
    lat,
    lng,
    obscured: r.sensitive === 'generalised',
    accuracy: Number(r.coordinateUncertaintyInMeters) || null,
    place: r.locality || (r.gridReference ? `Grid ref ${r.gridReference}` : ''),
    dataset: r.dataResourceName || '',
    url: `https://records.nbnatlas.org/occurrences/${encodeURIComponent(r.uuid)}`,
  };
}

const near = (lat, lng) => ({ lat, lon: lng, radius: NEAR_RADIUS_KM, fq: ['class:Aves', NOT_BLURRED] });

// Bird species recorded within NEAR_RADIUS_KM, with record counts.
export async function speciesNear(lat, lng) {
  const res = await cached(`nbn:counts:${lat.toFixed(4)},${lng.toFixed(4)}`, COUNTS_TTL, async () => {
    const data = await search({ ...near(lat, lng), pageSize: 0, facets: 'species', flimit: -1 });
    const f = (data.facetResults || []).find((x) => x.fieldName === 'species');
    return (f?.fieldResult || []).filter((x) => x.label && x.label.includes(' ')).map((x) => ({ sci: x.label, count: x.count }));
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, species: res.data };
}

// Most recent records within NEAR_RADIUS_KM (days = null: no date limit).
export async function recentNear(lat, lng, days = null) {
  const res = await cached(`nbn:near:${lat.toFixed(4)},${lng.toFixed(4)}:${days ?? 'all'}`, NEAR_TTL, async () => {
    const p = near(lat, lng);
    if (days) p.fq = [...p.fq, `occurrence_date:[NOW-${days}DAYS TO *]`];
    const data = await search({ ...p, pageSize: days ? 200 : 500, sort: 'occurrence_date', dir: 'desc' });
    return (data.occurrences || []).map(tidy).filter(Boolean);
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// Latest records of one species in the region (blurred ones included, flagged).
export async function recentInRegion(sci) {
  const res = await cached(`nbn:sp:${REGION.id}:${sci.toLowerCase()}`, SPECIES_TTL, async () => {
    const data = await search({ fq: [`species:"${sci.replace(/"/g, '')}"`, REGION.nbn], pageSize: 40, sort: 'occurrence_date', dir: 'desc' });
    return (data.occurrences || []).map(tidy).filter(Boolean);
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// ---------- an area (circle or boundary) ----------
// Records less precise than ~750 m are left out, so a record that might lie
// outside the area isn't counted as inside it.
function areaParams(area) {
  const where = area.type === 'circle'
    ? { lat: area.center[0], lon: area.center[1], radius: area.radiusKm }
    : { wkt: area.wkt };
  return { ...where, fq: ['class:Aves', NOT_BLURRED, 'coordinateUncertaintyInMeters:[0 TO 750]'] };
}

export async function speciesInArea(area) {
  const res = await cached(`nbn:area:counts:${area.key}`, COUNTS_TTL, async () => {
    const data = await search({ ...areaParams(area), pageSize: 0, facets: 'species', flimit: -1 });
    const f = (data.facetResults || []).find((x) => x.fieldName === 'species');
    return (f?.fieldResult || []).filter((x) => x.label && x.label.includes(' ')).map((x) => ({ sci: x.label, count: x.count }));
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, species: res.data };
}

export async function recentInArea(area, days = null) {
  const res = await cached(`nbn:area:recent:${area.key}:${days ?? 'all'}`, NEAR_TTL, async () => {
    const p = areaParams(area);
    if (days) p.fq = [...p.fq, `occurrence_date:[NOW-${days}DAYS TO *]`];
    const data = await search({ ...p, pageSize: days ? 200 : 500, sort: 'occurrence_date', dir: 'desc' });
    return (data.occurrences || []).map(tidy).filter(Boolean);
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// Number of records of every bird species in the region: { sci: count }.
// Used to rank search suggestions (commoner birds first). Cached 30 days.
export async function regionSpeciesCounts() {
  const res = await cached(`nbn:region:counts:${REGION.id}`, 30 * 24 * 60 * 60 * 1000, async () => {
    const data = await search({ fq: ['class:Aves', REGION.nbn], pageSize: 0, facets: 'species', flimit: -1 });
    const f = (data.facetResults || []).find((x) => x.fieldName === 'species');
    return Object.fromEntries((f?.fieldResult || []).map((x) => [x.label, x.count]));
  });
  return res.data;
}
