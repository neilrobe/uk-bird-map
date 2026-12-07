// birdinfo.js — "what to look for": identification details for a species.
//
// Source: the species' English Wikipedia article (text under CC BY-SA, so we
// credit and link it). We take the Description / Identification sections,
// pull out length, wingspan and weight, and sort sentences into groups
// (male, female, juvenile, flight, similar species, voice).
// IUCN status comes from Wikidata.

import { kv } from './store.js';

const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_PER_GROUP = 4;

const IUCN = {
  Q211005: { code: 'LC', label: 'Least Concern' },
  Q719675: { code: 'NT', label: 'Near Threatened' },
  Q278113: { code: 'VU', label: 'Vulnerable' },
  Q11394: { code: 'EN', label: 'Endangered' },
  Q219127: { code: 'CR', label: 'Critically Endangered' },
  Q239509: { code: 'EW', label: 'Extinct in the Wild' },
  Q237350: { code: 'EX', label: 'Extinct' },
  Q3245245: { code: 'DD', label: 'Data Deficient' },
};

const DESC_SECTION = /description|identification|appearance|plumage|morphology|characteristics|field marks/i;
const VOICE_SECTION = /voice|vocali[sz]ation|call|song/i;

// Order matters: a sentence goes in the first group it matches.
export const GROUPS = [
  { key: 'juvenile', label: 'Juvenile & immature', re: /\b(juveniles?|immatures?|young birds?|chicks?|nestlings?|fledglings?|first[- ](winter|summer|year)|second[- ](winter|summer|year)|sub-?adults?|eclipse)\b/i },
  { key: 'sexes', label: 'Male vs female', re: /\b(sexes|sexually dimorphic|dimorphism)\b|(?=.*\b(males?|drakes?|cocks?)\b)(?=.*\b(females?|hens?)\b)/i },
  { key: 'seasonal', label: 'Seasonal plumage', re: /\b(breeding plumage|non-breeding|winter plumage|summer plumage|in winter|in summer|moult|molt)\b/i },
  { key: 'female', label: 'Adult female', re: /\b(females?|hens?)\b/i },
  { key: 'male', label: 'Adult male', re: /\b(males?|drakes?|cocks?)\b/i },
  { key: 'flight', label: 'In flight', re: /\b(in flight|flight|flies|flying|wingbeats?|soaring|glides?|hover(s|ing)?)\b/i },
  { key: 'similar', label: 'Similar species', re: /\b(similar|confus(ed|ion)|distinguish(ed|able)?|told apart|differs? from|unlike|resembles?)\b/i },
];

const RANGE = String.raw`(\d+(?:[.,]\d+)?(?:\s*(?:–|-|—|to)\s*\d+(?:[.,]\d+)?)?)`;

function findMeasure(text, kind) {
  const patterns = {
    length: [
      new RegExp(String.raw`${RANGE}\s*(cm|mm)\b[^.;]{0,40}?\b(long|in length|length)\b`, 'i'),
      new RegExp(String.raw`\b(?:length|measures?|measuring)\b[^.;\d]{0,40}${RANGE}\s*(cm|mm)\b`, 'i'),
    ],
    wingspan: [
      new RegExp(String.raw`wing\s?-?span[^.;\d]{0,40}${RANGE}\s*(cm|mm|m)\b`, 'i'),
      new RegExp(String.raw`${RANGE}\s*(cm|mm|m)\b[^.;]{0,25}?wing\s?-?span`, 'i'),
      new RegExp(String.raw`${RANGE}\s*(cm|mm|m)\b[^.;]{0,15}?across the wings`, 'i'),
    ],
    weight: [
      new RegExp(String.raw`\b(?:weigh(?:s|ing|t)?|body mass|mass)\b[^.;\d]{0,40}${RANGE}\s*(kg|g)\b`, 'i'),
      new RegExp(String.raw`${RANGE}\s*(kg|g)\b[^.;]{0,20}?\b(?:in weight|weight)\b`, 'i'),
    ],
  }[kind];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return `${m[1].replace(/\s*(-|—|to)\s*/, '–').replace(/\s*–\s*/, '–')} ${m[2]}`;
  }
  return null;
}

function sentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"'(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25 && s.length < 600);
}

function splitSections(extract) {
  // Plain-text extract with "== Heading ==" markers.
  const out = [{ title: '', level: 1, text: '' }];
  for (const line of extract.split('\n')) {
    const m = line.match(/^(={2,})\s*(.+?)\s*\1\s*$/);
    if (m) out.push({ title: m[2], level: m[1].length, text: '' });
    else out[out.length - 1].text += line + '\n';
  }
  return out;
}

// Collect the text of matching sections, including their sub-sections.
function sectionText(sections, re, exclude = null) {
  let text = '';
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (!re.test(s.title)) continue;
    text += s.text + '\n';
    for (let j = i + 1; j < sections.length && sections[j].level > s.level; j++) {
      if (!(exclude && exclude.test(sections[j].title))) text += sections[j].text + '\n';
    }
  }
  return text.trim();
}

export function parseArticle(extract) {
  const sections = splitSections(extract || '');
  const lead = sections[0].text.trim();
  const desc = sectionText(sections, DESC_SECTION, VOICE_SECTION);
  const voice = sectionText(sections, VOICE_SECTION);
  const body = desc || lead;

  const facts = {
    length: findMeasure(body, 'length') || findMeasure(lead, 'length'),
    wingspan: findMeasure(body, 'wingspan') || findMeasure(lead, 'wingspan'),
    weight: findMeasure(body, 'weight') || findMeasure(lead, 'weight'),
  };

  const groups = Object.fromEntries(GROUPS.map((g) => [g.key, []]));
  const general = [];
  const MEASURE = /\d\s*(cm|mm|kg|g|lb|oz|in)\b/;
  const LOOKS = /colou?r|plumage|white|black|brown|grey|gray|red|orange|yellow|green|blue|buff|chestnut|streak|spot|patch|bar(red|s)?\b|stripe|mask|crest|\bbill|\blegs?\b|\beyes?\b|\btail|\bwings?\b/i;
  for (const s of sentences(desc)) {
    if (MEASURE.test(s) && !LOOKS.test(s.replace(/wing\s?-?span|across the wings/gi, ''))) continue; // just size numbers: shown as key facts
    const g = GROUPS.find((x) => x.re.test(s));
    if (g) { if (groups[g.key].length < MAX_PER_GROUP) groups[g.key].push(s); } else if (general.length < MAX_PER_GROUP) general.push(s);
  }
  const voiceSentences = sentences(voice).slice(0, 3);
  return { facts, general, groups, voice: voiceSentences, hasDescription: Boolean(desc), lead: sentences(lead).slice(0, 2) };
}

async function wikidataStatus(qid) {
  if (!qid) return null;
  try {
    const url = 'https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbgetentities', ids: qid, props: 'claims', format: 'json', origin: '*' });
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const claims = data.entities?.[qid]?.claims?.P141 || [];
    const id = claims.find((c) => c.rank === 'preferred')?.mainsnak?.datavalue?.value?.id || claims[0]?.mainsnak?.datavalue?.value?.id;
    return IUCN[id] || null;
  } catch {
    return null;
  }
}

// title: a Wikipedia article title if known (from the photo lookup), else the scientific name.
export async function getBirdInfo(sci, title) {
  const key = 'birdinfo:v1:' + sci.toLowerCase();
  const hit = await kv.get(key).catch(() => undefined);
  if (hit && Date.now() - hit.fetchedAt < CACHE_TTL) return hit.data;

  const url = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1',
    prop: 'extracts|pageprops', explaintext: '1', exsectionformat: 'wiki', ppprop: 'wikibase_item',
    titles: title || sci,
  });
  const res = await fetch(url);
  if (!res.ok) throw new Error('Wikipedia returned an error (' + res.status + ').');
  const data = await res.json();
  const page = data.query?.pages?.[0];
  if (!page || page.missing || !page.extract) {
    const empty = { title: null, facts: {}, general: [], groups: {}, voice: [], lead: [], status: null };
    await kv.set(key, { fetchedAt: Date.now(), data: empty }).catch(() => {});
    return empty;
  }
  const parsed = parseArticle(page.extract);
  const status = await wikidataStatus(page.pageprops?.wikibase_item);
  const info = { title: page.title, ...parsed, status };
  await kv.set(key, { fetchedAt: Date.now(), data: info }).catch(() => {});
  return info;
}
