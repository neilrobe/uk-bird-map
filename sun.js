// sun.js — where the sun is, and when the good light is, for any spot and day.
// Worked out on the device from standard solar-position formulas (accurate to
// about a minute, which is plenty for planning), so it works offline.
//
// Golden hour here means the sun between 4° below and 6° above the horizon;
// blue hour between 6° and 4° below. Far north in winter the sun may never
// climb above 6°, and in midsummer it may never get dark: both are handled.

const RAD = Math.PI / 180;
const DAY_MS = 864e5;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

const daysSinceJ2000 = (ms) => ms / DAY_MS - 0.5 + J1970 - J2000;

// Sun's altitude (degrees above the horizon) and compass bearing (degrees, 0 = north).
export function sunPosition(ms, lat, lng) {
  const d = daysSinceJ2000(ms);
  const M = RAD * (357.5291 + 0.98560028 * d);                       // mean anomaly
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;                         // ecliptic longitude
  const dec = Math.asin(Math.sin(L) * Math.sin(OBLIQUITY));
  const ra = Math.atan2(Math.sin(L) * Math.cos(OBLIQUITY), Math.cos(L));
  const sidereal = RAD * (280.16 + 360.9856235 * d) + RAD * lng;
  const H = sidereal - ra;                                            // hour angle
  const phi = RAD * lat;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azFromSouth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude: alt / RAD, bearing: ((azFromSouth / RAD) + 180 + 360) % 360 };
}

const STEP_MS = 2 * 60 * 1000;

// Everything about the light on one local calendar day (the day containing `day`).
export function lightForDay(day, lat, lng) {
  const start = new Date(day); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1); // DST-safe
  const samples = [];
  for (let t = start.getTime(); t <= end.getTime(); t += STEP_MS) samples.push({ t, ...sunPosition(t, lat, lng) });

  // Times where the altitude crosses `deg`, with direction, interpolated.
  const crossings = (deg) => {
    const out = [];
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1]; const b = samples[i];
      if ((a.altitude < deg) !== (b.altitude < deg)) {
        const f = (deg - a.altitude) / (b.altitude - a.altitude);
        out.push({ t: a.t + f * (b.t - a.t), rising: b.altitude > a.altitude, bearing: a.bearing + f * (((b.bearing - a.bearing + 540) % 360) - 180) });
      }
    }
    return out;
  };
  const first = (list, rising) => list.find((c) => c.rising === rising) || null;
  const last = (list, rising) => [...list].reverse().find((c) => c.rising === rising) || null;

  const horizon = crossings(-0.833);
  const low = crossings(-4);
  const high = crossings(6);
  const civil = crossings(-6);

  const noon = samples.reduce((m, s) => (s.altitude > m.altitude ? s : m), samples[0]);
  const lowest = samples.reduce((m, s) => (s.altitude < m.altitude ? s : m), samples[0]);

  const sunrise = first(horizon, true);
  const sunset = last(horizon, false);

  const span = (a, b) => (a && b && b.t > a.t ? { from: a.t, to: b.t } : null);
  return {
    sunrise, sunset,
    noon: { t: noon.t, altitude: noon.altitude, bearing: noon.bearing },
    morningBlue: span(first(civil, true), first(low, true)),
    morningGolden: span(first(low, true), first(high, true)),
    eveningGolden: span(last(high, false), last(low, false)),
    eveningBlue: span(last(low, false), last(civil, false)),
    neverUp: noon.altitude < -0.833,
    neverSets: lowest.altitude > -0.833,
    lowAllDay: noon.altitude >= -0.833 && noon.altitude < 6, // golden-ish light whenever it's up
    neverDark: lowest.altitude > -6,                          // midsummer far north
    daylightMs: sunrise && sunset ? sunset.t - sunrise.t : null,
  };
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassPoint = (bearing) => POINTS[Math.round(((bearing % 360) + 360) % 360 / 22.5) % 16];
