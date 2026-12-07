// ebird.js — eBird API access with on-device caching.
// The API key is entered in Settings and stored only in this browser.

import { kv } from './store.js';
import { REGION as AREA } from './region.js';

export const REGION = AREA.ebird;
const API = 'https://api.ebird.org/v2/';
const HOTSPOT_CACHE_KEY = 'hotspots:' + REGION;
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SPECIES_LIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const RECENT_MAX_AGE = 3 * 60 * 60 * 1000;
const LOCALE = 'en_UK'; // British English bird names
export const RECENT_DAYS = 30;

export function getKey() {
  try { return localStorage.getItem('ebirdKey') || ''; } catch { return ''; }
}

export function setKey(key) {
  try {
    if (key) localStorage.setItem('ebirdKey', key);
    else localStorage.removeItem('ebirdKey');
  } catch { /* storage blocked: key just won't persist */ }
}

export class EbirdError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

async function apiGet(path, key = getKey()) {
  if (!key) throw new EbirdError('nokey', 'Add your eBird API key in Settings to show hotspots.');
  let res;
  try {
    res = await fetch(API + path, { headers: { 'X-eBirdApiToken': key } });
  } catch {
    throw new EbirdError('network', navigator.onLine === false
      ? 'You\'re offline, so eBird couldn\'t be reached.'
      : 'Couldn\'t reach eBird. Check your connection and try again.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new EbirdError('badkey', 'eBird didn\'t accept the API key. Check it in Settings.');
  }
  if (!res.ok) throw new EbirdError('http', `eBird returned an error (${res.status}). Try again later.`);
  try { return await res.json(); } catch { throw new EbirdError('http', 'eBird sent a response the app couldn\'t read.'); }
}

// Return cached value if fresh; otherwise fetch, cache and return. If the
// fetch fails but an old copy exists, return the old copy (flagged stale).
async function cachedFetch(cacheKey, maxAge, fetcher) {
  const cached = await kv.get(cacheKey).catch(() => undefined);
  if (cached && Date.now() - cached.fetchedAt < maxAge) return cached;
  try {
    const fresh = { fetchedAt: Date.now(), data: await fetcher() };
    await kv.set(cacheKey, fresh).catch(() => {});
    return fresh;
  } catch (err) {
    if (cached) return { ...cached, stale: true };
    throw err;
  }
}

// ---------- hotspots ----------

// { fetchedAt: ms, hotspots: [...] } or undefined
export function getCached() {
  return kv.get(HOTSPOT_CACHE_KEY).catch(() => undefined);
}

export function isStale(cached) {
  return !cached || Date.now() - cached.fetchedAt > MAX_AGE_MS;
}

function tidyHotspot(h) {
  const lat = Number(h.lat);
  const lng = Number(h.lng);
  if (!h.locId || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: String(h.locId),
    name: String(h.locName || 'Unnamed hotspot'),
    lat,
    lng,
    latestObsDt: h.latestObsDt || null,
    species: Number.isFinite(Number(h.numSpeciesAllTime)) ? Number(h.numSpeciesAllTime) : null,
  };
}

export async function fetchHotspots(key = getKey()) {
  const data = await apiGet(`ref/hotspot/${REGION}?fmt=json`, key);
  if (!Array.isArray(data)) throw new EbirdError('http', 'eBird sent a response the app couldn\'t read.');
  const cached = { fetchedAt: Date.now(), hotspots: data.map(tidyHotspot).filter(Boolean) };
  await kv.set(HOTSPOT_CACHE_KEY, cached).catch(() => {});
  return cached;
}

// ---------- species names (taxonomy) ----------
// Cached forever as one map: code -> { com, sci, cat, order }

let taxaMemo = null;
async function loadTaxa() {
  if (!taxaMemo) taxaMemo = (await kv.get('taxa:' + LOCALE).catch(() => null)) || {};
  return taxaMemo;
}

export async function getNames(codes) {
  const taxa = await loadTaxa();
  const missing = [...new Set(codes)].filter((c) => !taxa[c]);
  for (let i = 0; i < missing.length; i += 150) {
    const chunk = missing.slice(i, i + 150);
    const rows = await apiGet(`ref/taxonomy/ebird?fmt=json&locale=${LOCALE}&species=${chunk.map(encodeURIComponent).join(',')}`);
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (!r.speciesCode) continue;
        taxa[r.speciesCode] = { com: r.comName || r.speciesCode, sci: r.sciName || '', cat: r.category || 'species', order: Number(r.taxonOrder) || 0, reportAs: r.reportAs || null };
      }
    }
  }
  if (missing.length) await kv.set('taxa:' + LOCALE, taxa).catch(() => {});
  return taxa;
}

// ---------- birds at a hotspot ----------

// All species ever recorded at a hotspot, in taxonomic order.
// Returns { fetchedAt, stale?, birds: [{ code, com, sci }] }
export async function getAllSpecies(locId) {
  const list = await cachedFetch('spp:' + locId, SPECIES_LIST_MAX_AGE, async () => {
    const codes = await apiGet(`product/spplist/${encodeURIComponent(locId)}`);
    return Array.isArray(codes) ? codes.map(String) : [];
  });
  const taxa = await getNames(list.data);
  const birds = list.data
    .map((code) => ({ code, ...(taxa[code] || { com: code, sci: '', cat: 'species', order: 1e9 }) }))
    .filter((b) => b.cat === 'species') // drop "gull sp.", hybrids, etc.
    .sort((a, b) => a.order - b.order);
  return { fetchedAt: list.fetchedAt, stale: list.stale, birds };
}

// Latest sighting of each species in the last RECENT_DAYS days, newest first.
// Returns { fetchedAt, stale?, birds: [{ code, com, sci, date, count }] }
export async function getRecent(locId) {
  const res = await cachedFetch('recent:' + locId, RECENT_MAX_AGE, async () => {
    const obs = await apiGet(`data/obs/${encodeURIComponent(locId)}/recent?back=${RECENT_DAYS}&sppLocale=${LOCALE}`);
    return Array.isArray(obs) ? obs.map((o) => ({
      code: String(o.speciesCode || ''),
      com: String(o.comName || o.speciesCode || ''),
      sci: String(o.sciName || ''),
      date: o.obsDt || null,
      count: Number.isFinite(Number(o.howMany)) ? Number(o.howMany) : null, // null = present, not counted
    })).filter((o) => o.code) : [];
  });
  const birds = [...res.data].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return { fetchedAt: res.fetchedAt, stale: res.stale, birds };
}

// ---------- one species across the region ----------

// Every species recorded in the region (for bird-name search). Cached 30 days.
export async function getRegionSpecies() {
  const list = await cachedFetch('spp:' + REGION, 30 * 24 * 60 * 60 * 1000, async () => {
    const codes = await apiGet(`product/spplist/${REGION}`);
    return Array.isArray(codes) ? codes.map(String) : [];
  });
  const taxa = await getNames(list.data);
  return list.data
    .map((code) => ({ code, ...(taxa[code] || {}) }))
    .filter((b) => b.cat === 'species' && b.com);
}

// Most recent sighting of a species at each location in the region (or `area`),
// in the last `back` days (eBird allows up to 30).
export async function getSpeciesRecent(code, back = RECENT_DAYS, area = REGION) {
  const res = await cachedFetch(`sprecent:${area}:${back}:${code}`, RECENT_MAX_AGE, async () => {
    const obs = await apiGet(`data/obs/${area}/recent/${encodeURIComponent(code)}?back=${back}&sppLocale=${LOCALE}&includeProvisional=true`);
    return Array.isArray(obs) ? obs.map((o) => ({
      source: 'ebird',
      locId: o.locId || null,
      place: o.locName || 'Unnamed location',
      lat: Number(o.lat),
      lng: Number(o.lng),
      date: o.obsDt || null,
      count: Number.isFinite(Number(o.howMany)) ? Number(o.howMany) : null,
      private: o.locationPrivate === true,
      subId: o.subId || null,
    })).filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng)) : [];
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// ---------- last recorded date of each species at a hotspot ----------
// eBird's API only gives dates for the last 30 days, so we read the hotspot's
// checklists newest first until every species has a date (or we've checked
// MAX_CHECKLISTS). Checklists never change, so each is fetched only once.

export const MAX_CHECKLISTS = 60;

async function checklistFeed(locId) {
  const res = await cachedFetch('feed:' + locId, RECENT_MAX_AGE, async () => {
    const rows = await apiGet(`product/lists/${encodeURIComponent(locId)}?maxResults=200`);
    return Array.isArray(rows) ? rows.map((r) => r.subId || r.subID).filter(Boolean) : [];
  });
  return res.data;
}

async function checklistSpecies(subId) {
  const key = 'chk:' + subId;
  const hit = await kv.get(key).catch(() => undefined);
  if (hit) return hit;
  const c = await apiGet(`product/checklist/view/${encodeURIComponent(subId)}`);
  const rec = { date: c?.obsDt || null, codes: [...new Set((c?.obs || []).map((o) => o.speciesCode).filter(Boolean))] };
  await kv.set(key, rec).catch(() => {});
  return rec;
}

// wanted: species codes. onUpdate({ dates, checked, total, oldest, done }) is
// called as results come in. Returns the same object when finished.
export async function lastSeenAtHotspot(locId, wanted, onUpdate = () => {}, cancelled = () => false) {
  const cacheKey = 'lastseen:' + locId;
  const want = new Set(wanted);
  const cached = await kv.get(cacheKey).catch(() => undefined);
  if (cached && Date.now() - cached.fetchedAt < 12 * 60 * 60 * 1000 && wanted.every((c) => cached.dates[c] || cached.complete)) {
    const out = { ...cached, done: true };
    onUpdate(out);
    return out;
  }

  const feed = await checklistFeed(locId);
  const state = { dates: {}, checked: 0, total: Math.min(feed.length, MAX_CHECKLISTS), oldest: null, done: false, complete: false };
  const taxa = await loadTaxa();
  const toSpecies = (code) => taxa[code]?.reportAs || code; // subspecies forms count as the species
  const remaining = () => [...want].filter((c) => !state.dates[c]).length;

  let next = 0;
  async function worker() {
    while (next < state.total && remaining() > 0 && !cancelled()) {
      const subId = feed[next++];
      let rec;
      try { rec = await checklistSpecies(subId); } catch { continue; }
      const unknown = rec.codes.filter((c) => !taxa[c]);
      if (unknown.length) await getNames(unknown).catch(() => {});
      for (const code of rec.codes.map(toSpecies)) {
        if (!rec.date) continue;
        const prev = state.dates[code];
        if (!prev || rec.date > prev) state.dates[code] = rec.date;
      }
      state.checked++;
      if (rec.date && (!state.oldest || rec.date < state.oldest)) state.oldest = rec.date;
      onUpdate({ ...state });
    }
  }
  await Promise.all([worker(), worker()]);
  if (cancelled()) return state; // left the page: don't cache a partial result
  state.done = true;
  // "complete": every checklist available was read, so missing dates are older than the feed
  state.complete = remaining() === 0 || feed.length <= MAX_CHECKLISTS;
  await kv.set(cacheKey, { fetchedAt: Date.now(), ...state }).catch(() => {});
  onUpdate({ ...state });
  return state;
}

// ---------- an area ----------
// Latest sighting of each species within distKm of a point, last 30 days
// (includes observers' personal locations, not just hotspots).
export async function getGeoRecent(lat, lng, distKm) {
  const d = Math.min(50, Math.max(1, Math.ceil(distKm)));
  const res = await cachedFetch(`geo:${lat.toFixed(3)},${lng.toFixed(3)}:${d}`, RECENT_MAX_AGE, async () => {
    const obs = await apiGet(`data/obs/geo/recent?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&dist=${d}&back=${RECENT_DAYS}&sppLocale=${LOCALE}`);
    return Array.isArray(obs) ? obs.map((o) => ({
      code: String(o.speciesCode || ''), com: String(o.comName || ''), sci: String(o.sciName || ''),
      date: o.obsDt || null, count: Number.isFinite(Number(o.howMany)) ? Number(o.howMany) : null,
      lat: Number(o.lat), lng: Number(o.lng), locId: o.locId || null,
    })).filter((o) => o.code && Number.isFinite(o.lat)) : [];
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// ---------- rare and unusual birds ----------
// eBird's "notable" list: species flagged by its regional filters as unusual
// for that place or season, each report with whether a reviewer has accepted
// it. Grouped here as species -> places (latest report at each place).
const NOTABLE_MAX_AGE = 30 * 60 * 1000;
export async function getNotable(days = 7) {
  const res = await cachedFetch(`notable:${REGION}:${days}`, NOTABLE_MAX_AGE, async () => {
    const obs = await apiGet(`data/obs/${REGION}/recent/notable?back=${days}&detail=simple&sppLocale=${LOCALE}`);
    return Array.isArray(obs) ? obs.map((o) => ({
      source: 'ebird',
      code: String(o.speciesCode || ''),
      com: String(o.comName || o.speciesCode || ''),
      sci: String(o.sciName || ''),
      locId: o.locId || null,
      place: o.locName || 'Unnamed location',
      lat: Number(o.lat),
      lng: Number(o.lng),
      date: o.obsDt || null,
      count: o.howMany > 0 ? Number(o.howMany) : null, // missing = seen but not counted
      private: o.locationPrivate === true,
      subId: o.subId || null,
      confirmed: o.obsValid === true && o.obsReviewed === true,
    })).filter((o) => o.code && Number.isFinite(o.lat) && Number.isFinite(o.lng)) : [];
  });
  const bySpecies = new Map();
  for (const o of res.data) {
    let sp = bySpecies.get(o.code);
    if (!sp) { sp = { code: o.code, com: o.com, sci: o.sci, places: new Map(), reports: 0, confirmed: false, latest: '' }; bySpecies.set(o.code, sp); }
    sp.reports++;
    if (o.confirmed) sp.confirmed = true;
    if (String(o.date) > sp.latest) sp.latest = String(o.date);
    const key = o.locId || `${o.lat.toFixed(3)},${o.lng.toFixed(3)}`;
    const prev = sp.places.get(key);
    if (!prev || String(o.date) > String(prev.date)) {
      sp.places.set(key, { ...o, count: Math.max(o.count ?? 0, prev?.count ?? 0) || o.count, confirmed: o.confirmed || Boolean(prev?.confirmed), reports: (prev?.reports || 0) + 1 });
    } else {
      prev.reports++;
      if (o.confirmed) prev.confirmed = true;
      if ((o.count ?? 0) > (prev.count ?? 0)) prev.count = o.count;
    }
  }
  const species = [...bySpecies.values()]
    .map((sp) => ({ ...sp, places: [...sp.places.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))) }))
    .sort((a, b) => b.latest.localeCompare(a.latest));
  return { fetchedAt: res.fetchedAt, stale: res.stale, species };
}

// ---------- every sighting on one day (for counting days a bird was seen) ----------
// One request per nation per day, for all species at once, so it's shared by
// every bird you flag. Stored compactly: places, and which places each species
// was reported at. Days more than two days ago rarely change, so they're kept
// for 40 days; the last two days are refreshed every 3 hours.
const DAY_KEEP_DAYS = 40;
export async function getDay(area, dateStr) { // dateStr 'YYYY-MM-DD'
  const [y, m, d] = dateStr.split('-');
  const ageDays = (Date.now() - new Date(`${dateStr}T00:00:00`).getTime()) / 864e5;
  const maxAge = ageDays < 2.5 ? RECENT_MAX_AGE : DAY_KEEP_DAYS * 864e5;
  const res = await cachedFetch(`day:${area}:${dateStr}`, maxAge, async () => {
    const obs = await apiGet(`data/obs/${area}/historic/${y}/${m}/${d}?rank=mrec&detail=simple&cat=species&includeProvisional=true&sppLocale=${LOCALE}`);
    const locs = [];                 // [locId, lat, lng, name]
    const index = new Map();         // locId -> position in locs
    const sp = {};                   // speciesCode -> [positions]
    for (const o of Array.isArray(obs) ? obs : []) {
      const lat = Number(o.lat); const lng = Number(o.lng);
      if (!o.speciesCode || !o.locId || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      let i = index.get(o.locId);
      if (i === undefined) { i = locs.length; index.set(o.locId, i); locs.push([o.locId, lat, lng, o.locName || '']); }
      (sp[o.speciesCode] ||= []).push(i);
    }
    return { locs, sp };
  });
  return { ...res.data, stale: res.stale };
}

// Drop saved days that have aged out, so storage doesn't keep growing.
export async function pruneDays() {
  const keys = await kv.keys().catch(() => []);
  const cutoff = Date.now() - DAY_KEEP_DAYS * 864e5;
  await Promise.all(keys.filter((k) => typeof k === 'string' && k.startsWith('day:'))
    .filter((k) => new Date(`${k.slice(-10)}T00:00:00`).getTime() < cutoff)
    .map((k) => kv.del(k).catch(() => {})));
}
