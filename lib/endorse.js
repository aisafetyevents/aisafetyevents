// Which orgs endorse which events. The directory lives in orgs.js; nothing is stored in the database.
import DIRECTORY from '../orgs.js';

// Paths the site may want for itself; an org cannot take these as its link.
export const RESERVED = new Set(['api', 'index', 'post', 'submit', 'review', 'admin', 'about', 'events', 'orgs', 'static', 'assets', 'public', 'www']);
export const isSlug = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(s) && !RESERVED.has(s);

const key = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const keys = (list) => new Set((Array.isArray(list) ? list : []).map(key).filter(Boolean));

// Drops malformed or repeated entries so one bad line cannot break the calendar.
export function compile(directory = DIRECTORY) {
  const seen = new Set();
  const out = [];
  for (const o of Array.isArray(directory) ? directory : []) {
    if (!o || !isSlug(o.slug) || seen.has(o.slug) || !key(o.name)) continue;
    seen.add(o.slug);
    out.push({
      slug: o.slug,
      name: String(o.name).trim().slice(0, 80),
      organizers: keys(o.organizers),
      sources: keys(o.sources),
      events: new Set((Array.isArray(o.events) ? o.events : []).filter((id) => typeof id === 'string')),
    });
  }
  return out;
}

export const ORGS = compile();

// Slugs of the orgs that endorse this event: it is theirs (organizer or calendar), or they listed its id.
export function endorsers(e, orgs = ORGS) {
  const organizer = key(e.organizer);
  const source = key(e.source);
  return orgs
    .filter((o) => o.events.has(e.id) || (organizer && o.organizers.has(organizer)) || (source && o.sources.has(source)))
    .map((o) => o.slug);
}

export const publicOrgs = (orgs = ORGS) => orgs.map(({ slug, name }) => ({ slug, name }));
