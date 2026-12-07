// sitephotos.js — Google-Maps-style strip of bird photos for a hotspot or spot.
// Two sources, each labelled:
//   - "You": photos you add, resized and stored only on this device
//   - "iNaturalist": bird photos taken within 1.5 km (openly licensed)

import { photos as myPhotos } from './store.js';
import * as inat from './inat.js';

const MAX_SIDE = 2000;
const THUMB_SIDE = 480;
const SRC = { mine: 'You', inat: 'iNaturalist' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => { const t = new Date(String(d || '').replace(' ', 'T')); return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

let objectUrls = [];
function blobUrl(blob) { const u = URL.createObjectURL(blob); objectUrls.push(u); return u; }
function releaseUrls() { objectUrls.forEach((u) => URL.revokeObjectURL(u)); objectUrls = []; }

export function photoStripHtml() {
  return `<section class="photo-strip" data-photo-strip aria-label="Photos">
    <div class="ps-row" data-ps-row>
      <label class="ps-tile ps-add" title="Add your photos">
        <input type="file" accept="image/*" multiple hidden data-ps-input>
        <svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        <span>Add photos</span>
      </label>
      <div class="ps-tile ps-loading"><span class="spinner"></span></div>
    </div>
    <p class="ps-note small muted" data-ps-note></p>
  </section>`;
}

// ---------- fetching ----------

async function resize(file, maxSide) {
  let source;
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Not an image the browser can read.'));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = source.width; const h = source.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Couldn\'t process that photo.');
  return { blob, width: canvas.width, height: canvas.height };
}

// ---------- strip ----------

export async function loadPhotoStrip(root, { site, lat, lng, name, stillHere, toast }) {
  const strip = root.querySelector('[data-photo-strip]');
  if (!strip) return;
  releaseUrls();
  const row = strip.querySelector('[data-ps-row]');
  const note = strip.querySelector('[data-ps-note]');
  let items = [];
  let remote = null; // null = still loading
  const problems = [];

  const tileHtml = (it, i) => `<button type="button" class="ps-tile ps-photo" data-i="${i}" aria-label="${esc(it.caption || 'Photo')} (${SRC[it.source]})">
      <img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">
      <span class="ps-src ps-src-${it.source}">${SRC[it.source]}</span>
    </button>`;

  function render() {
    if (!stillHere() || !document.body.contains(strip)) return;
    row.querySelectorAll('.ps-photo, .ps-loading').forEach((el) => el.remove());
    row.insertAdjacentHTML('beforeend', items.map(tileHtml).join('') + (remote === null ? '<div class="ps-tile ps-loading"><span class="spinner"></span></div>' : ''));
    row.querySelectorAll('.ps-photo').forEach((b) => b.addEventListener('click', () => openViewer(items, Number(b.dataset.i), { onDelete: removeMine })));
    const counts = Object.keys(SRC).map((k) => [k, items.filter((x) => x.source === k).length]).filter(([, n]) => n);
    note.innerHTML = [
      counts.length ? counts.map(([k, n]) => `${n} from ${SRC[k]}`).join(' · ') : (remote === null ? '' : 'No bird photos from here yet. Add your own!'),
      problems.length ? `<span class="warn">${problems.map(esc).join(' · ')}</span>` : '',
    ].filter(Boolean).join('<br>');
  }

  async function loadMine() {
    let mine = [];
    try { mine = await myPhotos.list(site); } catch { /* no db */ }
    mine.sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
    return mine.map((p) => ({
      source: 'mine', id: p.id, thumb: blobUrl(p.thumb), full: blobUrl(p.image),
      caption: name, date: p.takenAt, credit: 'Your photo · stored on this device',
    }));
  }

  async function removeMine(it) {
    await myPhotos.remove(it.id);
    items = items.filter((x) => x !== it);
    render();
    toast?.('Photo deleted');
  }

  // Your photos first, instantly
  items = await loadMine();
  render();

  // Adding photos
  const input = strip.querySelector('[data-ps-input]');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    toast?.(`Adding ${files.length} photo${files.length === 1 ? '' : 's'}…`);
    let added = 0;
    for (const file of files) {
      try {
        const big = await resize(file, MAX_SIDE);
        const small = await resize(file, THUMB_SIDE);
        await myPhotos.add({ site, image: big.blob, thumb: small.blob, width: big.width, height: big.height, takenAt: new Date(file.lastModified || Date.now()).toISOString() });
        added++;
      } catch (err) {
        console.warn(err);
      }
    }
    // Ask the browser not to clear stored photos when space runs low.
    try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
    const others = items.filter((x) => x.source !== 'mine');
    releaseUrls();
    items = [...(await loadMine()), ...others.map((x) => ({ ...x }))];
    render();
    toast?.(added === files.length ? `Added ${added} photo${added === 1 ? '' : 's'}` : `Added ${added} of ${files.length} photos (some couldn't be read)`);
  });

  // Bird photos taken nearby (iNaturalist)
  try {
    remote = await inat.photosNear(lat, lng);
  } catch {
    remote = [];
    problems.push('iNaturalist photos unavailable');
  }
  items = [...items.filter((x) => x.source === 'mine'), ...remote];
  render();
}

// ---------- full-screen viewer ----------

export function openViewer(items, start, { onDelete } = {}) {
  let idx = start;
  const el = document.createElement('div');
  el.className = 'viewer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  document.body.appendChild(el);

  function close() {
    el.remove();
    document.removeEventListener('keydown', onKey, true);
  }
  function go(d) { idx = (idx + d + items.length) % items.length; render(); }
  // Capture phase, so Escape closes only the viewer and not the panel behind it.
  function onKey(e) {
    const handled = { Escape: close, ArrowLeft: () => go(-1), ArrowRight: () => go(1) }[e.key];
    if (!handled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    handled();
  }
  document.addEventListener('keydown', onKey, true);

  function render() {
    const it = items[idx];
    if (!it) { close(); return; }
    el.innerHTML = `
      <button type="button" class="v-close" aria-label="Close">×</button>
      ${items.length > 1 ? '<button type="button" class="v-nav v-prev" aria-label="Previous">‹</button><button type="button" class="v-nav v-next" aria-label="Next">›</button>' : ''}
      <figure>
        <img src="${esc(it.full)}" alt="${esc(it.caption || '')}" referrerpolicy="no-referrer">
        <figcaption>
          <span class="ps-src ps-src-${it.source}">${SRC[it.source]}</span>
          <strong>${esc(it.caption || '')}</strong>${it.sub ? ` <i>${esc(it.sub)}</i>` : ''}
          <span class="v-meta">${[fmtDate(it.date), esc(it.credit)].filter(Boolean).join(' · ')}</span>
          <span class="v-actions">
            ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">View source</a>` : ''}
            ${it.source === 'mine' ? '<button type="button" class="v-delete">Delete photo</button>' : ''}
            <span class="v-count">${idx + 1} / ${items.length}</span>
          </span>
        </figcaption>
      </figure>`;
    el.querySelector('.v-close').onclick = close;
    el.querySelector('.v-prev')?.addEventListener('click', () => go(-1));
    el.querySelector('.v-next')?.addEventListener('click', () => go(1));
    el.querySelector('.v-delete')?.addEventListener('click', async () => {
      if (!window.confirm('Delete this photo from this device?')) return;
      await onDelete?.(it);
      items = items.filter((x) => x !== it);
      if (!items.length) close(); else { idx = Math.min(idx, items.length - 1); render(); }
    });
  }
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  // swipe on phones
  let x0 = null;
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  el.addEventListener('pointerup', (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 50) go(e.clientX < x0 ? 1 : -1); x0 = null; });
  render();
}
