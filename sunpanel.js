// sunpanel.js — the "Light" card on a hotspot or spot: golden hours, sunrise
// and sunset with their compass directions, and a small compass drawing.
// Collapsed it's a one-line summary; tap to see the detail and change the day.

import { lightForDay, sunPosition, compassPoint } from './sun.js';

const time = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const range = (s) => (s ? `${time(s.from)}–${time(s.to)}` : '—');
const dayLabel = (d) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - today) / 864e5);
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return diff === 0 ? `Today · ${date}` : diff === 1 ? `Tomorrow · ${date}` : date;
};
const duration = (ms) => `${Math.floor(ms / 3600e3)} h ${String(Math.round((ms % 3600e3) / 60e3)).padStart(2, '0')} min`;

export const sunBoxHtml = () => '<details class="sun-box" id="sun-box"><summary></summary><div class="sun-detail"></div></details>';

// Compass: sunrise and sunset directions, the sun's arc, and where it is now.
function compassSvg(L, lat, lng, isToday) {
  const C = 50; const R = 38;
  const at = (bearing, r = R) => [C + r * Math.sin(bearing * Math.PI / 180), C - r * Math.cos(bearing * Math.PI / 180)];
  const ray = (b, cls) => { const [x, y] = at(b); return `<line class="${cls}" x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><circle class="${cls}-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/>`; };
  // the sun's path across the sky, drawn closer to the centre the higher it is
  let path = '';
  if (L.sunrise && L.sunset) {
    const pts = [];
    for (let t = L.sunrise.t; t <= L.sunset.t; t += 10 * 60e3) {
      const p = sunPosition(t, lat, lng);
      const [x, y] = at(p.bearing, R * (1 - Math.max(0, p.altitude) / 90));
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    path = `<polyline class="sun-arc" points="${pts.join(' ')}"/>`;
  }
  let now = '';
  if (isToday) {
    const p = sunPosition(Date.now(), lat, lng);
    if (p.altitude > -0.833) {
      const [x, y] = at(p.bearing, R * (1 - p.altitude / 90));
      now = `<circle class="sun-now" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5"><title>The sun now: ${compassPoint(p.bearing)}, ${Math.round(p.altitude)}° up</title></circle>`;
    }
  }
  const ticks = ['N', 'E', 'S', 'W'].map((t, i) => { const [x, y] = at(i * 90, R + 8); return `<text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}">${t}</text>`; }).join('');
  return `<svg class="sun-compass" viewBox="0 0 100 100" role="img" aria-label="Compass showing sunrise ${L.sunrise ? compassPoint(L.sunrise.bearing) : 'none'} and sunset ${L.sunset ? compassPoint(L.sunset.bearing) : 'none'}">
    <circle class="ring" cx="${C}" cy="${C}" r="${R}"/>${ticks}${path}
    ${L.sunrise ? ray(L.sunrise.bearing, 'sun-rise') : ''}${L.sunset ? ray(L.sunset.bearing, 'sun-set') : ''}${now}
    <circle class="hub" cx="${C}" cy="${C}" r="2.5"/></svg>`;
}

// light: the spot's "best light" ('morning' | 'evening' | 'both' | 'any'), to highlight.
export function fillSunBox(root, { lat, lng, light = 'any' }) {
  const box = root.querySelector('#sun-box');
  if (!box) return;
  let offset = 0;
  const render = () => {
    const day = new Date(); day.setDate(day.getDate() + offset);
    const L = lightForDay(day, lat, lng);
    const hlMorning = light === 'morning' || light === 'both';
    const hlEvening = light === 'evening' || light === 'both';

    let summary;
    if (L.neverUp) summary = 'Sun doesn\'t rise today';
    else if (L.lowAllDay) summary = `Low golden sun all day · ${time(L.sunrise.t)}–${time(L.sunset.t)}`;
    else summary = `Golden hour ${range(L.morningGolden)} and ${range(L.eveningGolden)}`;
    box.querySelector('summary').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
      <span><span class="label">Light${offset ? ` · ${dayLabel(day)}` : ' today'}</span><span class="value">${summary}</span></span>`;

    const row = (label, value, cls = '') => `<div class="sun-row ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
    const rows = [
      row('Morning golden hour', L.lowAllDay ? 'Low sun all day' : range(L.morningGolden), `golden${hlMorning ? ' hl' : ''}`),
      row('Sunrise', L.sunrise ? `${time(L.sunrise.t)} · ${compassPoint(L.sunrise.bearing)} (${Math.round(L.sunrise.bearing)}°)` : '—', 'rise'),
      row('Sun highest', `${time(L.noon.t)} · ${Math.max(0, Math.round(L.noon.altitude))}° up, ${compassPoint(L.noon.bearing)}`),
      row('Sunset', L.sunset ? `${time(L.sunset.t)} · ${compassPoint(L.sunset.bearing)} (${Math.round(L.sunset.bearing)}°)` : '—', 'set'),
      row('Evening golden hour', L.lowAllDay ? 'Low sun all day' : range(L.eveningGolden), `golden${hlEvening ? ' hl' : ''}`),
    ].join('');
    const blue = [L.morningBlue, L.eveningBlue].filter(Boolean).map(range).join(' and ');
    const notes = [
      L.daylightMs ? `${duration(L.daylightMs)} of daylight` : '',
      blue ? `blue hour ${blue}` : '',
      L.neverDark ? 'it never gets fully dark tonight' : '',
    ].filter(Boolean).join(' · ');

    box.querySelector('.sun-detail').innerHTML = `
      <div class="sun-day" role="group" aria-label="Day">
        <button type="button" class="icon-btn" data-sun="-1" aria-label="Previous day"${offset <= -30 ? ' disabled' : ''}><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <span>${dayLabel(day)}</span>
        <button type="button" class="icon-btn" data-sun="1" aria-label="Next day"${offset >= 365 ? ' disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
        ${offset ? '<button type="button" class="link-btn" data-sun="0">Today</button>' : ''}
      </div>
      <div class="sun-body">${compassSvg(L, lat, lng, offset === 0)}<dl class="sun-times">${rows}</dl></div>
      <p class="tiny muted">${notes}${notes ? '. ' : ''}Golden hour: sun up to 6° above the horizon. Times in your device's time zone; hills and cliffs will shorten them.</p>`;
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sun]');
    if (!b) return;
    const step = Number(b.dataset.sun);
    offset = step === 0 ? 0 : offset + step;
    render();
  });
  render();
}
