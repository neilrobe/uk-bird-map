// store.js — where "my spots" live.
//
// The rest of the app only uses the functions exported here, so a sync
// backend can be added later without touching the UI. Data rules that make
// sync possible:
//   - every spot has a random `id`, `createdAt`, `updatedAt` and `deviceId`
//   - deleting leaves a tombstone ({ id, deleted: true, updatedAt }) so other
//     devices learn about the deletion
//   - merging keeps whichever copy of an id has the newest `updatedAt`

export const SCHEMA_VERSION = 1;
export const LIGHT_OPTIONS = ['morning', 'evening', 'both', 'any'];

const DB_NAME = 'birdmap';
const DB_VERSION = 2; // v2 adds the 'photos' store
let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('spots')) db.createObjectStore('spots', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('photos')) {
          const ps = db.createObjectStore('photos', { keyPath: 'id' });
          ps.createIndex('site', 'site');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

// Run `fn(objectStore)` in a transaction; resolves with fn's request result
// once the transaction has committed.
async function run(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Small key/value store (used for the eBird hotspot cache).
export const kv = {
  get: (key) => run('kv', 'readonly', (s) => s.get(key)),
  set: (key, value) => run('kv', 'readwrite', (s) => s.put(value, key)),
  del: (key) => run('kv', 'readwrite', (s) => s.delete(key)),
  keys: () => run('kv', 'readonly', (s) => s.getAllKeys()),
};

function safeLocal(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function deviceId() {
  let id = safeLocal(() => localStorage.getItem('deviceId'), null);
  if (!id) {
    id = randomId();
    safeLocal(() => localStorage.setItem('deviceId', id));
  }
  return id;
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const round5 = (n) => Math.round(n * 1e5) / 1e5;
const validTime = (t) => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : null);

// Clean up a spot's user-editable fields. Returns null if it's unusable.
export function normalizeSpot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const name = str(raw.name, 120);
  if (!name) return null;

  const species = Array.isArray(raw.species)
    ? [...new Set(raw.species.map((s) => str(s, 60)).filter(Boolean))].slice(0, 50)
    : [];
  const months = Array.isArray(raw.months)
    ? [...new Set(raw.months.map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b)
    : [];
  const rating = Number(raw.rating);

  return {
    name,
    species,
    months,
    light: LIGHT_OPTIONS.includes(raw.light) ? raw.light : 'any',
    hide: raw.hide === true,
    access: str(raw.access, 2000),
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
    lat: round5(lat),
    lng: round5(lng),
    ebirdLocId: typeof raw.ebirdLocId === 'string' && /^L\d+$/.test(raw.ebirdLocId) ? raw.ebirdLocId : null,
  };
}

// A record as stored/exported: either a full spot or a tombstone.
function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const updatedAt = validTime(raw.updatedAt);
  if (!updatedAt) return null;
  const base = { id: raw.id.slice(0, 64), updatedAt, deviceId: str(raw.deviceId, 64) || null };
  if (raw.deleted === true) return { ...base, deleted: true };
  const spot = normalizeSpot(raw);
  if (!spot) return null;
  return { ...base, ...spot, createdAt: validTime(raw.createdAt) || updatedAt };
}

const allRecords = () => run('spots', 'readonly', (s) => s.getAll());

export async function list() {
  return (await allRecords()).filter((r) => !r.deleted);
}

export async function get(id) {
  const r = await run('spots', 'readonly', (s) => s.get(id));
  return r && !r.deleted ? r : null;
}

// Create or update a spot. Pass `id` to update an existing one.
export async function put(input) {
  const spot = normalizeSpot(input);
  if (!spot) throw new Error('A spot needs a name and a valid location.');
  const now = new Date().toISOString();
  const existing = input.id ? await run('spots', 'readonly', (s) => s.get(input.id)) : null;
  const record = {
    id: input.id || randomId(),
    ...spot,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    deviceId: deviceId(),
  };
  await run('spots', 'readwrite', (s) => s.put(record));
  return record;
}

export async function remove(id) {
  const tombstone = { id, deleted: true, updatedAt: new Date().toISOString(), deviceId: deviceId() };
  await run('spots', 'readwrite', (s) => s.put(tombstone));
}

export async function exportAll() {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    spots: await allRecords(),
  };
}

// Merge records from an export (object or bare array). Newest updatedAt wins.
export async function importMerge(data) {
  const incoming = Array.isArray(data) ? data : data?.spots;
  if (!Array.isArray(incoming)) throw new Error('That file doesn\'t look like a spots export.');
  if (!Array.isArray(data) && Number(data.schemaVersion) > SCHEMA_VERSION) {
    throw new Error('That file was made by a newer version of the app. Reload to update, then try again.');
  }
  const current = new Map((await allRecords()).map((r) => [r.id, r]));
  const result = { added: 0, updated: 0, deleted: 0, unchanged: 0, invalid: 0 };
  const toWrite = [];

  for (const raw of incoming) {
    const rec = normalizeRecord(raw);
    if (!rec) { result.invalid++; continue; }
    const mine = current.get(rec.id);
    if (mine && Date.parse(mine.updatedAt) >= Date.parse(rec.updatedAt)) { result.unchanged++; continue; }
    if (rec.deleted) { if (mine && !mine.deleted) result.deleted++; else result.unchanged++; }
    else if (mine && !mine.deleted) result.updated++;
    else result.added++;
    toWrite.push(rec);
    current.set(rec.id, rec);
  }

  if (toWrite.length) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('spots', 'readwrite');
      const s = tx.objectStore('spots');
      toWrite.forEach((r) => s.put(r));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  return result;
}

// ---------- my photos (stay on this device) ----------
// { id, site: 'h:<locId>' | 's:<spotId>', image: Blob, thumb: Blob, width, height, takenAt, addedAt }

export const photos = {
  list: (site) => run('photos', 'readonly', (s) => s.index('site').getAll(site)),
  add: async (rec) => {
    const record = { id: randomId(), addedAt: new Date().toISOString(), ...rec };
    await run('photos', 'readwrite', (s) => s.put(record));
    return record;
  },
  remove: (id) => run('photos', 'readwrite', (s) => s.delete(id)),
  count: () => run('photos', 'readonly', (s) => s.count()),
};
