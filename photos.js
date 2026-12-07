// photos.js — bird photos from Wikipedia (each species' lead image).
// eBird's API has no photos, so we look up each scientific name on
// Wikipedia, 50 at a time, and cache the thumbnail URLs on the device.

import { kv } from './store.js';

const CACHE_KEY = 'photos:v1';
const MISS_RETRY_MS = 30 * 24 * 60 * 60 * 1000; // re-check "no photo" after 30 days
const THUMB_PX = 200;

let memo = null;
async function load() {
  if (!memo) memo = (await kv.get(CACHE_KEY).catch(() => null)) || {};
  return memo;
}

export const wikiUrl = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

// sciNames -> { [sci]: { thumb, title } | null }
export async function getPhotos(sciNames) {
  const cache = await load();
  const now = Date.now();
  const wanted = [...new Set(sciNames.filter(Boolean))];
  const missing = wanted.filter((n) => !cache[n] || (!cache[n].thumb && now - cache[n].t > MISS_RETRY_MS));

  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      origin: '*',
      redirects: '1',
      prop: 'pageimages',
      piprop: 'thumbnail',
      pithumbsize: String(THUMB_PX),
      titles: chunk.join('|'),
    });
    let data;
    try {
      const res = await fetch(url);
      if (!res.ok) break;
      data = await res.json();
    } catch {
      break; // offline or blocked: show placeholders, try again next time
    }
    const q = data?.query || {};
    const follow = new Map();
    (q.normalized || []).forEach((n) => follow.set(n.from, n.to));
    (q.redirects || []).forEach((r) => follow.set(r.from, r.to));
    const pages = new Map((q.pages || []).map((p) => [p.title, p]));
    for (const name of chunk) {
      let title = name;
      for (let hops = 0; follow.has(title) && hops < 3; hops++) title = follow.get(title);
      const page = pages.get(title);
      cache[name] = page && !page.missing
        ? { thumb: page.thumbnail?.source || null, title: page.title, t: now }
        : { thumb: null, title: null, t: now };
    }
  }
  if (missing.length) await kv.set(CACHE_KEY, cache).catch(() => {});

  const out = {};
  for (const n of wanted) out[n] = cache[n] || null;
  return out;
}
