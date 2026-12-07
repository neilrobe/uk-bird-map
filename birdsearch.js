// birdsearch.js — forgiving bird-name search ("ospry" → Osprey).
// Matches against common and scientific names of every species recorded in
// the region on eBird, plus some colloquial and regional names.

const ALIASES = {
  'sea eagle': 'White-tailed Eagle',
  'erne': 'White-tailed Eagle',
  'bonxie': 'Great Skua',
  'tystie': 'Black Guillemot',
  'hoodie': 'Hooded Crow',
  'bubbly jock': 'Wild Turkey',
  'whaup': 'Eurasian Curlew',
  'curlew': 'Eurasian Curlew',
  'peewit': 'Northern Lapwing',
  'peesweep': 'Northern Lapwing',
  'lapwing': 'Northern Lapwing',
  'shelduck': 'Common Shelduck',
  'kingfisher': 'Common Kingfisher',
  'dipper': 'White-throated Dipper',
  'capercaillie': 'Western Capercaillie',
  'puffin': 'Atlantic Puffin',
  'wren': 'Eurasian Wren',
  'jay': 'Eurasian Jay',
  'buzzard': 'Common Buzzard',
  'kestrel': 'Eurasian Kestrel',
  'sparrowhawk': 'Eurasian Sparrowhawk',
  'gannet': 'Northern Gannet',
  'fulmar': 'Northern Fulmar',
  'golden plover': 'European Golden Plover',
  'snow bunting': 'Snow Bunting',
  // England, Wales and Northern Ireland, and everyday short names
  'yaffle': 'European Green Woodpecker',
  'green woodpecker': 'European Green Woodpecker',
  'hedge sparrow': 'Dunnock',
  'jenny wren': 'Eurasian Wren',
  'robin': 'European Robin',
  'blackbird': 'Eurasian Blackbird',
  'magpie': 'Eurasian Magpie',
  'jackdaw': 'Western Jackdaw',
  'starling': 'European Starling',
  'swallow': 'Barn Swallow',
  'house martin': 'Western House Martin',
  'swift': 'Common Swift',
  'cuckoo': 'Common Cuckoo',
  'nuthatch': 'Eurasian Nuthatch',
  'treecreeper': 'Eurasian Treecreeper',
  'bullfinch': 'Eurasian Bullfinch',
  'goldfinch': 'European Goldfinch',
  'greenfinch': 'European Greenfinch',
  'hobby': 'Eurasian Hobby',
  'oystercatcher': 'Eurasian Oystercatcher',
  'coot': 'Eurasian Coot',
  'moorhen': 'Common Moorhen',
  'teal': 'Eurasian Teal',
  'wigeon': 'Eurasian Wigeon',
  'bittern': 'Eurasian Bittern',
  'spoonbill': 'Eurasian Spoonbill',
  'stone curlew': 'Eurasian Stone-curlew',
  'thick knee': 'Eurasian Stone-curlew',
  'nightjar': 'European Nightjar',
  'goatsucker': 'European Nightjar',
  'honey buzzard': 'European Honey-buzzard',
  'chough': 'Red-billed Chough',
  'cornish chough': 'Red-billed Chough',
  'woodcock': 'Eurasian Woodcock',
  'eider': 'Common Eider',
  'cuddy duck': 'Common Eider',
  'scoter': 'Common Scoter',
  'little owl': 'Little Owl',
  'barn owl': 'Western Barn Owl',
  'kittiwake': 'Black-legged Kittiwake',
  'shag': 'European Shag',
  'cormorant': 'Great Cormorant',
  'heron': 'Grey Heron',
  'egret': 'Little Egret',
  'pied wagtail': 'White Wagtail',
  'water rail': 'Water Rail',
  'turtle dove': 'European Turtle Dove',
  'collared dove': 'Eurasian Collared Dove',
  'woodpigeon': 'Common Wood Pigeon',
  'wood pigeon': 'Common Wood Pigeon',
  'pheasant': 'Common Pheasant',
  'kite': 'Red Kite',
};

export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Optimal string alignment distance (Levenshtein + adjacent swaps).
function distance(a, b) {
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev2 = null;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[n];
}

const similarity = (a, b) => 1 - distance(a, b) / Math.max(a.length, b.length);

// How well one typed word matches one name word (0..1). A typed word that is
// shorter than the name word is compared with the same-length start of it, so
// half-typed words still match ("gold" ~ "goldeneye").
function wordScore(q, w) {
  if (w === q) return 1;
  if (w.startsWith(q)) return 0.9 + 0.1 * (q.length / w.length);
  const whole = similarity(q, w);
  const prefix = q.length < w.length ? similarity(q, w.slice(0, q.length + 1)) * 0.9 : 0;
  return Math.max(whole, prefix);
}

function scoreName(q, qWords, name) {
  if (!name) return 0;
  if (name === q) return 100;
  if (name.startsWith(q)) return 92 - Math.min(10, name.length - q.length) * 0.2;
  const words = name.split(' ');
  if (words.some((w) => w.startsWith(q))) return 85;
  if (name.includes(q)) return 78;
  // every typed word must fuzzily match some word of the name
  let total = 0;
  for (const qw of qWords) {
    let best = 0;
    for (const w of words) best = Math.max(best, wordScore(qw, w));
    if (best < 0.6) { total = -1; break; }
    total += best;
  }
  const wordwise = total > 0 ? (total / qWords.length) * 72 : 0;
  const whole = similarity(q, name) * 65;
  return Math.max(wordwise, whole);
}

export class BirdIndex {
  // birds: [{ code, com, sci }]
  constructor(birds) {
    this.birds = birds.map((b) => ({ ...b, nCom: normalize(b.com), nSci: normalize(b.sci), records: null }));
    const byCom = new Map(this.birds.map((b) => [b.nCom, b]));
    this.aliases = Object.entries(ALIASES)
      .map(([alias, com]) => ({ alias: normalize(alias), bird: byCom.get(normalize(com)) }))
      .filter((a) => a.bird);
  }

  get size() { return this.birds.length; }

  // { sci: number of records in the region } — commoner birds rank higher
  // among equally good matches.
  setPopularity(counts) {
    for (const b of this.birds) b.records = counts[b.sci] ?? 0;
  }

  // Returns { matches: [{ bird, score }], fuzzy: bool } — fuzzy=true means
  // nothing matched closely, so the UI should say "Did you mean…".
  search(query, limit = 5) {
    const q = normalize(query);
    if (q.length < 2) return { matches: [], fuzzy: false };
    const qWords = q.split(' ');
    const scores = new Map();
    const bump = (bird, s) => { if (s > (scores.get(bird) || 0)) scores.set(bird, s); };
    for (const b of this.birds) {
      bump(b, scoreName(q, qWords, b.nCom));
      bump(b, scoreName(q, qWords, b.nSci) - 3);
    }
    for (const a of this.aliases) bump(a.bird, scoreName(q, qWords, a.alias) - 1);
    // A small boost for commonly recorded birds (at most ~5 points), so
    // "gull" lists Herring Gull before Ivory Gull, but a closer spelling
    // match still wins.
    const boost = (b) => (b.records ? Math.log10(b.records + 1) * 0.8 : 0);
    const ranked = [...scores.entries()]
      .filter(([, s]) => s >= 42)
      .sort((x, y) => (y[1] + boost(y[0])) - (x[1] + boost(x[0])) || x[0].com.length - y[0].com.length)
      .slice(0, limit)
      .map(([bird, score]) => ({ bird, score }));
    return { matches: ranked, fuzzy: ranked.length > 0 && ranked[0].score < 75 };
  }

  exact(query) {
    const q = normalize(query);
    return this.birds.find((b) => b.nCom === q || b.nSci === q)
      || this.aliases.find((a) => a.alias === q)?.bird
      || null;
  }
}
