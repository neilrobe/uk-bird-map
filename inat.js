// inat.js — iNaturalist API (free, no key). Each observation has its own
// location and, usually, a photo of that actual bird.
//
// iNaturalist blurs the location of threatened species ("obscured"). Those
// are excluded from "near this hotspot" results, because the blurred point
// may be many km away, and flagged as approximate elsewhere.

import { kv } from './store.js';
import { REGION } from './region.js';

const API = 'https://api.inaturalist.org/v1/';
const QUALITY = 'research,needs_id'; // leave out "casual" (captive, no date, etc.)
const NEAR_TTL = 3 * 60 * 60 * 1000;
const COUNTS_TTL = 7 * 24 * 60 * 60 * 1000;
const SPECIES_TTL = 60 * 60 * 1000;
export const NEAR_RADIUS_KM = 1.5;
// Fallback if the region's iNaturalist place can't be looked up: a box around it.
const [S, W, N, E] = REGION.bbox;
const REGION_BBOX = { swlat: S, swlng: W, nelat: N, nelng: E };

export class InatError extends Error {}

let lastCall = 0;
async function apiGet(path, params) {
  // iNaturalist asks for no more than about one request per second.
  const wait = 1000 - (Date.now() - lastCall);
  lastCall = Date.now() + Math.max(0, wait);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  let res;
  try {
    res = await fetch(API + path + '?' + new URLSearchParams(params), { headers: { Accept: 'application/json' } });
  } catch {
    throw new InatError(navigator.onLine === false ? 'Offline: iNaturalist not available.' : 'Couldn\'t reach iNaturalist.');
  }
  if (!res.ok) throw new InatError(`iNaturalist returned an error (${res.status}).`);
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

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const speciesName = (t) => (t?.name || '').split(' ').slice(0, 2).join(' '); // subspecies -> species

function photoOf(p) {
  if (!p?.url || !p.license_code) return null; // only openly licensed photos
  return {
    thumb: p.url.replace(/\/square\./, '/small.'),
    attribution: p.attribution || '',
    license: p.license_code,
  };
}

function tidyObs(o) {
  const [lat, lng] = String(o.location || '').split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !o.taxon) return null;
  return {
    source: 'inat',
    id: o.id,
    sci: speciesName(o.taxon),
    com: o.taxon.preferred_common_name || '',
    date: o.time_observed_at || o.observed_on || null,
    place: o.place_guess || '',
    lat,
    lng,
    obscured: Boolean(o.obscured || o.geoprivacy === 'obscured' || o.taxon_geoprivacy === 'obscured'),
    accuracy: Number.isFinite(o.positional_accuracy) ? o.positional_accuracy : null,
    user: o.user?.login || '',
    url: o.uri || `https://www.inaturalist.org/observations/${o.id}`,
    photo: photoOf(o.photos?.[0]),
    grade: o.quality_grade,
  };
}

// Bird observations within NEAR_RADIUS_KM of a point in the last `days` days.
// days = null: no date limit (the 200 most recent observations).
export async function recentNear(lat, lng, days = 30) {
  const key = `inat:near:${lat.toFixed(4)},${lng.toFixed(4)}:${days ?? 'all'}`;
  const res = await cached(key, NEAR_TTL, async () => {
    const data = await apiGet('observations', {
      iconic_taxa: 'Aves', lat, lng, radius: NEAR_RADIUS_KM, ...(days ? { d1: daysAgo(days) } : {}),
      quality_grade: QUALITY, order_by: 'observed_on', order: 'desc', per_page: 200,
    });
    return (data.results || []).map(tidyObs).filter((o) => o && !o.obscured && o.sci);
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// All bird species ever seen within NEAR_RADIUS_KM, with counts.
export async function speciesNear(lat, lng) {
  const key = `inat:counts:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const res = await cached(key, COUNTS_TTL, async () => {
    const data = await apiGet('observations/species_counts', {
      iconic_taxa: 'Aves', lat, lng, radius: NEAR_RADIUS_KM, quality_grade: QUALITY, per_page: 500,
    });
    return (data.results || []).filter((r) => r.taxon?.rank === 'species').map((r) => ({
      source: 'inat',
      sci: r.taxon.name,
      com: r.taxon.preferred_common_name || r.taxon.name,
      count: r.count,
      photo: photoOf(r.taxon.default_photo ? { url: r.taxon.default_photo.square_url, ...r.taxon.default_photo } : null),
    }));
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, species: res.data };
}

// ---------- species search across the region ----------

async function regionFilter() {
  const cacheKey = 'inat:place:' + REGION.id;
  const hit = await kv.get(cacheKey).catch(() => undefined);
  if (hit?.id) return { place_id: hit.id };
  try {
    const data = await apiGet('places/autocomplete', { q: REGION.inat, per_page: 10 });
    const named = (data.results || []).filter((r) => r.name === REGION.inat);
    const p = named.find((r) => /GB|United Kingdom/i.test(r.display_name || '')) || named[0];
    if (p?.id) {
      await kv.set(cacheKey, { id: p.id }).catch(() => {});
      return { place_id: p.id };
    }
  } catch { /* fall through */ }
  return REGION_BBOX;
}

// Scientific name -> iNaturalist taxon id, or null.
// Only an exact match is accepted: iNaturalist's search also matches common
// names in other languages, so "Bubo bubo" (Eurasian Eagle-Owl) would
// otherwise return Great Crested Grebe ("búbos vöcsök" in Hungarian).
// A match on a scientific synonym (iNaturalist using a newer name) counts.
async function taxonId(sci) {
  const key = 'inat:taxon:v2:' + sci.toLowerCase();
  const hit = await kv.get(key).catch(() => undefined);
  if (hit) return hit.id;
  const want = sci.toLowerCase();
  const isMatch = (r) => r && r.rank === 'species' && (r.iconic_taxon_name === 'Aves' || r.iconic_taxon_name === undefined)
    && (r.name?.toLowerCase() === want || r.matched_term?.toLowerCase() === want);
  let t = null;
  const auto = await apiGet('taxa/autocomplete', { q: sci, per_page: 10 });
  t = (auto.results || []).find(isMatch) || null;
  if (!t) {
    const search = await apiGet('taxa', { q: sci, rank: 'species', iconic_taxa: 'Aves', per_page: 30 });
    t = (search.results || []).find(isMatch) || null;
  }
  await kv.set(key, { id: t ? t.id : null }).catch(() => {});
  return t ? t.id : null;
}

// Most recent observations of one species in the region (any date, newest first).
export async function recentInRegion(sci) {
  const res = await cached(`inat:sp:v3:${REGION.id}:${sci.toLowerCase()}`, SPECIES_TTL, async () => {
    const id = await taxonId(sci);
    if (!id) return [];
    const where = await regionFilter();
    const data = await apiGet('observations', {
      taxon_id: id, ...where, quality_grade: QUALITY, order_by: 'observed_on', order: 'desc', per_page: 60,
    });
    return (data.results || []).map(tidyObs).filter(Boolean);
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}

// Bird photos taken within NEAR_RADIUS_KM (any date, newest first), openly licensed only.
export async function photosNear(lat, lng) {
  const key = `inat:photos:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const res = await cached(key, 24 * 60 * 60 * 1000, async () => {
    const data = await apiGet('observations', {
      iconic_taxa: 'Aves', lat, lng, radius: NEAR_RADIUS_KM, photos: 'true',
      photo_license: 'cc0,cc-by,cc-by-nc,cc-by-sa,cc-by-nc-sa,cc-by-nd,cc-by-nc-nd',
      quality_grade: QUALITY, order_by: 'observed_on', order: 'desc', per_page: 30,
    });
    return (data.results || []).map((o) => {
      const t = tidyObs(o);
      if (!t || t.obscured || !t.photo) return null;
      const full = o.photos[0].url.replace(/\/square\./, '/large.');
      return { source: 'inat', thumb: t.photo.thumb, full, caption: t.com || t.sci, sub: t.sci, date: t.date, credit: t.photo.attribution, url: t.url };
    }).filter(Boolean);
  });
  return res.data;
}

// ---------- what males, females and juveniles look like ----------
// Uses iNaturalist's annotations (observers tag photos with Sex and Life
// Stage). Most-liked, openly licensed photos first. Photos tagged as dead,
// as eggs, or as a nest/construction are skipped. Cached 30 days per species.

const TERM = { lifeStage: 1, adult: 2, egg: 7, juvenile: 8, sex: 9, female: 10, male: 11, alive: 17, dead: 19, evidence: 22, construction: 35 };
const OPEN_LICENCES = 'cc0,cc-by,cc-by-nc,cc-by-sa,cc-by-nc-sa,cc-by-nd,cc-by-nc-nd';
const PER_KIND = 6;

function annotationsOf(o) {
  const set = new Set();
  for (const a of o.annotations || []) if ((a.vote_score ?? 0) >= 0) set.add(`${a.controlled_attribute_id}|${a.controlled_value_id}`);
  return set;
}
const has = (set, attr, val) => set.has(`${attr}|${val}`);

function toPhoto(o) {
  const p = o.photos?.[0];
  if (!p?.url || !p.license_code) return null;
  return {
    source: 'inat',
    thumb: p.url.replace(/\/square\./, '/medium.'),
    full: p.url.replace(/\/square\./, '/large.'),
    credit: p.attribution || '',
    url: o.uri || `https://www.inaturalist.org/observations/${o.id}`,
    date: o.observed_on || null,
  };
}

async function annotated(taxon, attr, value) {
  const data = await apiGet('observations', {
    taxon_id: taxon, term_id: attr, term_value_id: value, photos: 'true', photo_license: OPEN_LICENCES,
    quality_grade: 'research', order_by: 'votes', per_page: 20,
  });
  return data.results || [];
}

// -> { male: [photo], female: [photo], juvenile: [photo] } (each up to PER_KIND)
export async function sexAgePhotos(sci) {
  const res = await cached('inat:sexage:v2:' + sci.toLowerCase(), 30 * 24 * 60 * 60 * 1000, async () => {
    const id = await taxonId(sci);
    if (!id) return { male: [], female: [], juvenile: [] };
    const ok = (o, wantJuvenile) => {
      const a = annotationsOf(o);
      if (has(a, TERM.alive, TERM.dead) || has(a, TERM.lifeStage, TERM.egg) || has(a, TERM.evidence, TERM.construction)) return false;
      return wantJuvenile ? has(a, TERM.lifeStage, TERM.juvenile) : !has(a, TERM.lifeStage, TERM.juvenile);
    };
    const pick = (list, wantJuvenile) => list.filter((o) => ok(o, wantJuvenile)).map(toPhoto).filter(Boolean).slice(0, PER_KIND);
    const male = pick(await annotated(id, TERM.sex, TERM.male), false);
    const female = pick(await annotated(id, TERM.sex, TERM.female), false);
    const juvenile = pick(await annotated(id, TERM.lifeStage, TERM.juvenile), true);
    return { male, female, juvenile };
  });
  return res.data;
}

// ---------- an area ----------
// Latest bird observations in an area's bounding box (or circle), newest
// first; the caller trims them to the exact area. days = null: no limit
// (the most recent `pages` × 200 observations).
export async function recentInArea(area, days = null, pages = 1) {
  const res = await cached(`inat:area:${area.key}:${days ?? 'all'}:${pages}`, NEAR_TTL, async () => {
    const where = area.type === 'circle'
      ? { lat: area.center[0], lng: area.center[1], radius: area.radiusKm }
      : { swlat: area.bbox[0], swlng: area.bbox[1], nelat: area.bbox[2], nelng: area.bbox[3] };
    const out = [];
    for (let page = 1; page <= pages; page++) {
      const data = await apiGet('observations', {
        iconic_taxa: 'Aves', ...where, ...(days ? { d1: daysAgo(days) } : {}),
        quality_grade: QUALITY, order_by: 'observed_on', order: 'desc', per_page: 200, page,
      });
      out.push(...(data.results || []).map(tidyObs).filter((o) => o && !o.obscured && o.sci));
      if ((data.results || []).length < 200) break;
    }
    return out;
  });
  return { fetchedAt: res.fetchedAt, stale: res.stale, obs: res.data };
}
