// Shared by the site's API routes and the ingestion pipeline: one schema, one dedupe rule.
export const TYPES = ['Conference', 'Workshop', 'Talk', 'Meetup', 'Course', 'Fellowship', 'Competition', 'Protest', 'Action', 'Other'];

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const str = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'in', 'at', 'on', 'to', 'with', 'by', 'meetup', 'meeting', 'event', 'online', '2026', '2027', '2028']);
export function tokens(title) {
  return slug(title).split('-').filter((w) => w && !STOP.has(w));
}
export function dedupeKey(e) {
  return e.start + '|' + tokens(e.title).join('-');
}

// https only, tracking and invite-code parameters removed.
export function cleanUrl(u, base) {
  try {
    const x = new URL(u, base);
    if (x.protocol !== 'https:') return '';
    for (const k of [...x.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid|ref|c|k|tk|aff)$/i.test(k)) x.searchParams.delete(k);
    }
    x.hash = '';
    return x.toString().replace(/\?$/, '');
  } catch {
    return '';
  }
}

// Returns a clean event, or null if it lacks a title, a valid start date or an https link.
export function normalize(raw, { base, via = 'auto', source = '' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const title = str(raw.title, 160);
  const start = raw.start;
  if (!title || !isDate(start)) return null;
  const url = cleanUrl(str(raw.url, 500), base);
  if (!url) return null;
  const e = {
    title,
    start,
    end: isDate(raw.end) && raw.end >= start ? raw.end : start,
    duration: str(raw.duration, 40),
    city: str(raw.city, 80),
    country: str(raw.country, 80),
    online: raw.online === true,
    type: TYPES.includes(raw.type) ? raw.type : 'Other',
    organizer: str(raw.organizer, 120),
    cost: str(raw.cost, 60),
    applyBy: isDate(raw.applyBy) ? raw.applyBy : '',
    url,
    time: str(raw.time, 80),
    source: str(raw.source || source, 120),
    via,
  };
  e.id = start + '-' + (slug(title) || 'event');
  e.dedupeKey = dedupeKey(e);
  return e;
}

// existing: [{ start, title, url, city, dedupeKey }]. Returns the matching entry or null.
export function findDuplicate(e, existing) {
  const t = new Set(tokens(e.title));
  for (const x of existing) {
    if (x.start !== e.start) continue;
    if (x.url && x.url === e.url) return x;
    if ((x.dedupeKey || dedupeKey(x)) === e.dedupeKey) return x;
    const u = new Set(tokens(x.title));
    let inter = 0;
    for (const w of t) if (u.has(w)) inter++;
    const jaccard = inter / (t.size + u.size - inter || 1);
    const sameCity = !e.city || !x.city || e.city.toLowerCase() === x.city.toLowerCase();
    if (jaccard >= 0.6 && sameCity) return x;
  }
  return null;
}
