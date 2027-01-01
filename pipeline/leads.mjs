// Leads to calendars that are not read yet: links to calendars on a page, the calendar behind an event, and what is in it.
import { feedAddress, structuredEvents } from './adapters.mjs';
import { parseIcsEvents, icsFeed } from './extract.mjs';

// The kind of source an address can be, or '' when its events have to be found by hand.
export function kindOf(url) {
  if (/^https:\/\/(www\.)?(lu\.ma|luma\.com)\/(?!event\/|e\/)[\w-]+/i.test(url)) return 'luma';
  if (/^https:\/\/(www\.)?meetup\.com\/(?!topics\/|find\/)[\w-]+/i.test(url)) return 'meetup';
  if (/^https:\/\/calendar\.google\.com\/calendar\//i.test(url)) return 'google';
  if (/^https:\/\/(www\.)?eventbrite\.[a-z.]+\/o\//i.test(url)) return 'jsonld';
  return '';
}

// One key for every way to write the address of a calendar.
export const sourceKey = (url) => (url.match(/\bcal-\w+/) || url.toLowerCase().match(/meetup\.com\/[\w-]+/) || [url.toLowerCase().replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')])[0];

// Addresses under luma.com and meetup.com that are pages of the service itself.
const SERVICE = /^https:\/\/(www\.)?((lu\.ma|luma\.com)\/(user|embed|discover|signin|home|pricing|create|about|help|terms|privacy|app|ios|android|_next|explore|blog|careers|calendar\/manage)\b|meetup\.com\/(cities|apps|login|register|help|about|lp|pro|blog|media|privacy|terms|accessibility|cookie)\b)/i;
const decode = (s) => s.replace(/&amp;|\\u0026/g, '&').replace(/\\\//g, '/').replace(/&(quot|#34|#39|apos|lt|gt);|\\"/g, '"');

const isEvent = (url) => /^https:\/\/(www\.)?(lu\.ma|luma\.com)\/(?=[a-z0-9]{8}$)(?=\D*\d)/.test(url);

// Calendar addresses anywhere in a page's source: links, embedded calendars and the data of the page.
export function calendarLinks(html) {
  const found = new Map();
  for (const [raw] of decode(String(html)).matchAll(/(?:https?|webcal):\/\/(?:(?:www\.)?(?:lu\.ma|luma\.com)|api\.(?:lu\.ma|luma\.com)|(?:www\.)?meetup\.com|calendar\.google\.com\/calendar|(?:www\.)?eventbrite\.[a-z.]+\/o)\/[^\s"'<>\\)]+/gi)) {
    let url = raw.replace(/^(http|webcal):/i, 'https:');
    const cal = url.match(/(?:\b|%3D)(cal-\w+)/i);
    if (cal) url = `https://luma.com/calendar/${cal[1]}`;
    url = url.replace(/#.*$/, '');
    if (!/calendar\.google\.com/.test(url)) url = url.replace(/\?.*$/, '');
    if (!kindOf(url) || SERVICE.test(url)) continue;
    if (/calendar\.google\.com/.test(url) && !/[?&](src|cid)=\w|\/ical\//.test(url)) continue;
    if (!found.has(sourceKey(url))) found.set(sourceKey(url), url);
  }
  // A group's calendar has a name; a single event has eight random characters. Events are only a way to the calendar.
  const all = [...found.values()];
  const single = all.filter(isEvent);
  const named = all.filter((u) => !isEvent(u));
  return named.some((u) => /lu\.ma|luma\.com/.test(u)) ? named : [...named, ...single.slice(0, 2)];
}

// Pages of the same site that may hold its events, the most likely first.
export function eventPages(html, base) {
  const home = new URL(base);
  const out = new Map();
  for (const [, href, text] of String(html).matchAll(/<a\s[^>]*href=["']([^"'#]+)[^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    let url;
    try { url = new URL(decode(href), base); } catch { continue; }
    if (url.protocol !== 'https:' || url.host !== home.host || url.pathname === home.pathname) continue;
    // On a host shared by many groups, only what lies under the group's own address is its page.
    if (/(^|\.)(github\.com|sites\.google\.com|linktr\.ee|substack\.com)$/.test(home.host) && !url.pathname.startsWith(home.pathname)) continue;
    const words = `${url.pathname} ${text.replace(/<[^>]+>/g, ' ')}`;
    if (!/\b(events?|calendar|calendrier|kalender|agenda|eventos|veranstaltung(en)?|termine|evenimente|événements|évènements|eventi|wydarzenia|meetups?)\b/i.test(words)) continue;
    const depth = url.pathname.split('/').filter(Boolean).length;
    if (!out.has(url.href) || out.get(url.href) > depth) out.set(url.href, depth);
  }
  return [...out].sort((a, b) => a[1] - b[1]).slice(0, 2).map(([url]) => url);
}

const SAFETY = /\bA\.?I\.?[- ](safety|alignment|governance|risks?|control|policy|security|takeover|extinction)|\balignment\b|superintelligen|existential|\bsafe ai\b|\bx-?risk|pause\s?(ai|ia)\b|control\s?ai\b|interpretab|\bAGI\b|\bASI\b|responsible ai|disempower|\b(stop|freeze|regulate|resist)(ing)? (the )?(AI|superintelligence)\b|seguridad de la ia|sécurité de l.ia|KI-(sicherheit|risik)/i;

// What a calendar holds: its own name, its events, those ahead, and those whose text mentions AI safety.
export function weigh(body, today, { kind = 'ics', url = '' } = {}) {
  if (kind === 'jsonld') {
    const events = structuredEvents(body, url);
    const ahead = events.filter((e) => (e.start.day || new Date(e.start.ms).toISOString()) >= today);
    return { name: events[0]?.host || '', total: events.length, ahead: ahead.length, about: events.filter((e) => SAFETY.test(`${e.title} ${e.about || ''}`)).length };
  }
  const { refs } = icsFeed(body, { today });
  const events = parseIcsEvents(body).filter((e) => e.SUMMARY);
  const about = events.filter((e) => SAFETY.test(`${e.SUMMARY} ${e.DESCRIPTION || ''}`)).length;
  const name = ((body.match(/^X-WR-CALNAME:(.*)$/m) || [])[1] || '').replace(/\\([,;\\])/g, '$1').trim();
  return { name: /^personal$/i.test(name) ? '' : name, total: events.length, ahead: refs.size, about };
}

// Worth reading in full: the calendar's name says so, or many of its events do. An empty calendar goes by who led to it.
export const likely = (c) => SAFETY.test(c.name) || (c.about > 0 && c.about >= c.total * 0.3) || (!c.total && SAFETY.test([...c.via].join(' ')));

// Runs a job for each item, a few at a time, so that no site gets a burst of requests.
export async function each(items, width, job) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await job(items[i], i); }
  }));
  return out;
}

// The calendars behind a list of addresses, each once, without those that are read already: [{ url, feed, kind, via }].
export async function resolveAll(leads, known, load) {
  const byKey = new Map();
  for (const lead of leads) {
    const key = sourceKey(lead.url);
    if (!byKey.has(key)) byKey.set(key, { ...lead, via: new Set() });
    byKey.get(key).via.add(lead.via);
  }
  const open = [];
  const read = new Set();
  const lost = [];
  const feeds = new Map();
  await each([...byKey.values()], 4, async (lead) => {
    const kind = /\/event\//.test(lead.url) ? 'luma' : kindOf(lead.url);
    if (known.has(sourceKey(lead.url))) { lead.via.forEach((v) => read.add(v)); return; }
    let feed;
    try { feed = kind === 'jsonld' ? lead.url : await feedAddress({ kind, url: lead.url }, load); } catch (err) { lost.push({ url: lead.url, why: err.message }); return; }
    const key = sourceKey(feed);
    if (known.has(key)) { lead.via.forEach((v) => read.add(v)); return; }
    if (feeds.has(key)) { lead.via.forEach((v) => feeds.get(key).via.add(v)); return; }
    const item = { ...lead, kind, feed };
    feeds.set(key, item);
    open.push(item);
  });
  return { open, read, lost };
}
