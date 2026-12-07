// area.js — a searchable area: a place's boundary, or a circle.
//
// Most UK towns and villages are only a point in OpenStreetMap, so
// those become a circle sized by the kind of place (adjustable). Lochs, lakes,
// parks, reserves and council areas usually have a real boundary.

const MAX_POINTS = 80;
export const RADIUS_OPTIONS = [0.5, 1, 2, 5];
const DEFAULT_RADIUS = { city: 4, town: 2, suburb: 1, village: 1, hamlet: 0.5, neighbourhood: 0.5, quarter: 1, locality: 0.5, isolated_dwelling: 0.5, farm: 0.5 };

const round = (n) => Math.round(n * 1e5) / 1e5;

// Keep at most MAX_POINTS points (evenly spaced), closed ring.
function simplifyRing(ring) {
  let pts = ring.map(([x, y]) => [round(x), round(y)]);
  if (pts.length > MAX_POINTS) {
    const step = pts.length / MAX_POINTS;
    pts = Array.from({ length: MAX_POINTS }, (_, i) => pts[Math.floor(i * step)]);
  }
  const [fx, fy] = pts[0]; const [lx, ly] = pts[pts.length - 1];
  if (fx !== lx || fy !== ly) pts.push([fx, fy]);
  // anticlockwise outer ring (what WKT services expect)
  let area2 = 0;
  for (let i = 0; i < pts.length - 1; i++) area2 += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  return area2 < 0 ? pts.reverse() : pts;
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a / 2);
}

function inRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function haversineKm(a, b) {
  const R = 6371; const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]); const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function circleArea(name, center, radiusKm) {
  const dLat = radiusKm / 111.2;
  const dLng = radiusKm / (111.2 * Math.cos((center[0] * Math.PI) / 180));
  return {
    type: 'circle', name, center, radiusKm,
    bbox: [center[0] - dLat, center[1] - dLng, center[0] + dLat, center[1] + dLng],
    key: `c:${center[0].toFixed(4)},${center[1].toFixed(4)}:${radiusKm}`,
  };
}

// From a Nominatim search result (with polygon_geojson=1).
export function areaFromPlace(p) {
  const g = p.geojson;
  let ring = null;
  if (g?.type === 'Polygon') ring = g.coordinates[0];
  if (g?.type === 'MultiPolygon') ring = g.coordinates.map((poly) => poly[0]).sort((a, b) => ringArea(b) - ringArea(a))[0];
  if (!ring || ring.length < 4) {
    const r = DEFAULT_RADIUS[p.kind] ?? 1;
    return circleArea(p.name, [p.lat, p.lng], r);
  }
  const pts = simplifyRing(ring);
  const lats = pts.map((q) => q[1]); const lngs = pts.map((q) => q[0]);
  const bbox = [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)];
  const center = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
  // radius of a circle that covers the whole boundary (for circle-only services)
  const radiusKm = Math.max(...pts.map(([x, y]) => haversineKm(center, [y, x])));
  return {
    type: 'polygon', name: p.name, ring: pts, bbox, center, radiusKm,
    wkt: `POLYGON((${pts.map(([x, y]) => `${x} ${y}`).join(',')}))`,
    key: `p:${p.name}:${center[0].toFixed(4)},${center[1].toFixed(4)}:${pts.length}`,
  };
}

export function contains(area, lat, lng) {
  if (area.type === 'circle') return haversineKm(area.center, [lat, lng]) <= area.radiusKm;
  if (lat < area.bbox[0] || lat > area.bbox[2] || lng < area.bbox[1] || lng > area.bbox[3]) return false;
  return inRing(lng, lat, area.ring);
}

// Leaflet-friendly outline: [[lat, lng], ...]
export const outline = (area) => (area.type === 'polygon' ? area.ring.map(([x, y]) => [y, x]) : null);
