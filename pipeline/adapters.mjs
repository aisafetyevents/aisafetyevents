// Readers for sites that need more than a page or a feed address: finding the feed behind a Luma, Meetup or Google
// Calendar address, the LessWrong and EA Forum APIs, and the event data many pages carry for search engines (JSON-LD).
import { cleanAddress } from '../lib/address.js';
import { placeIn, zoneAt } from '../lib/geo.js';
import { eventPage } from '../lib/normalize.js';
import { localTimes, momentOf, validZone } from '../lib/time.js';

// A check for bots loads without an error, and the pipeline would then read "no events" from it. It is not worked
// around: the source is reported, so that someone can find another address or ask the site.
export function blockedPage(text) {
  const t = String(text || '');
  return t.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]+>/gi, '').length < 4000
    && /Security Checkpoint|verifying your browser|Failed to verify your browser|Just a moment\.\.\.|Attention Required! \| Cloudflare|Verify you are human|are not a robot|enable JavaScript and cookies to continue/i.test(t);
}

export const lumaFeed = (id) => `https://api.lu.ma/ics/get?entity=calendar&id=${id}`;

// The calendar id on a Luma calendar's page: in the link that opens the app, or else in the page's own data.
export function lumaCalendarId(html) {
  const m = String(html).match(/luma:\/\/calendar\/(cal-\w+)/) || String(html).match(/"calendar":\s*\{"[^{}]*?"api_id":\s*"(cal-\w+)"/)
    || String(html).match(/"calendar_api_id":\s*"(cal-\w+)"/);
  return m ? m[1] : '';
}

// The iCal feed behind an address that people know: luma.com/mox, meetup.com/some-group, or a Google Calendar link.
export async function feedAddress({ kind, url }, getText) {
  const x = new URL(url);
  if (kind === 'luma') {
    const id = (url.match(/\bcal-\w+/) || [])[0] || lumaCalendarId(await getText(url));
    if (!id) throw new Error('No Luma calendar on that page');
    return lumaFeed(id);
  }
  if (kind === 'meetup') {
    const group = x.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}(?=\/)/, '').split('/')[1];
    if (!/^[\w-]+$/.test(group || '')) throw new Error('No Meetup group in that address');
    return `https://www.meetup.com/${group}/events/ical/`;
  }
  if (/^\/calendar\/ical\//.test(x.pathname)) return url;
  const cid = x.searchParams.get('cid');
  const id = x.searchParams.get('src') || (cid && (cid.includes('@') ? cid : Buffer.from(cid, 'base64').toString()));
  if (!/^[\w.%+#-]+@[\w.-]+$/.test(id || '')) throw new Error('No Google calendar in that address');
  return `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;
}

const moment = (iso) => (Number.isFinite(Date.parse(iso)) ? { ms: Date.parse(iso), tz: '' } : null);
const lastDayOf = (start, end) => {
  const t = end || start;
  return t.day || new Date(t.ms).toISOString().slice(0, 10);
};
const clean = (s, max) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/[\s|]+/g, ' ').trim().slice(0, max);

// The same shape as icsFeed gives: one line per event for the model, and the exact times by REF number.
function feedOf(header, events, { today, tz = '', home = '', note }) {
  const from = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10);
  const refs = new Map();
  const lines = [];
  for (const e of events) {
    const lastDay = lastDayOf(e.start, e.end);
    if (lastDay < from) continue;
    const ref = lines.length + 1;
    const show = (t) => (!t ? '' : t.clock ? `${t.day} ${t.clock} (local time)` : t.day || new Date(t.ms).toISOString().slice(0, 16).replace('T', ' ') + ' (UTC)');
    lines.push([`REF: ${ref}`, `EVENT: ${clean(e.title, 200)}`, `START: ${show(e.start)}`, `END: ${show(e.end)}`, `LOCATION: ${clean(e.location, 200)}`,
      `FORMAT: ${e.format || ''}`, `HOST: ${clean(e.host, 100)}`, `URL: ${e.url}`, `ABOUT: ${clean(e.about, 300)}`].join(' | '));
    refs.set(ref, { title: e.title, text: e.about, location: e.location, host: e.host, type: e.type, time: e.time, caution: e.caution, applyBy: e.applyBy, times: [{ start: e.start, end: e.end, lastDay, cancelled: Boolean(e.cancelled) }], url: e.url, idUrl: '', knownTz: e.start.tz || tz, homeTz: home, format: e.format });
  }
  return { header, lines, refs, problems: [], note: note || `${events.length} events, ${lines.length} upcoming` };
}
// Why a site refused, for "Source health". A browser check is answered with 429 or 403, which else reads like too many requests.
export function refusal(res) {
  const check = /challenge/i.test(res.headers.get('x-vercel-mitigated') || res.headers.get('cf-mitigated') || '');
  return `HTTP ${res.status}${check ? ', a browser check that our reader cannot pass' : ''}`;
}
const utcToday = () => new Date().toISOString().slice(0, 10);

// { "entries": [{ "event": { name, url, start_at, end_at, timezone, place } }] }: the list behind pauseai.info/events. The
// page itself only shows the events in the visitor's country, the list has all of them.
export function entriesFeed(body, { tz = '', home = '', today = utcToday() } = {}) {
  let entries;
  try { ({ entries } = JSON.parse(body)); } catch { /* not JSON */ }
  if (!Array.isArray(entries)) throw new Error('The answer is not a list of events');
  const events = entries.map((x) => x?.event || x).filter((e) => e?.name && moment(e.start_at));
  // As with every repeating event: the dates of the next 90 days. The list has each date of a series as an event of its own.
  const times = new Map();
  for (const e of events) times.set(e.name, (times.get(e.name) || 0) + 1);
  const until = Date.parse(today) + 90 * 864e5;
  const page = (url) => { try { return new URL(url, 'https://lu.ma/').href; } catch { return ''; } }; // some are only the name of a Luma page
  // A Google Calendar entry for a whole day comes as midnight UTC.
  const start = (e) => (/calendar\.google\.com/.test(e.url) && /T00:00:00(\.0+)?Z$/.test(e.start_at) ? { day: e.start_at.slice(0, 10) } : { ...moment(e.start_at), tz: validZone(e.timezone) });
  // Such an entry ends at midnight after its last day.
  const end = (e) => (start(e).day && moment(e.end_at)?.ms > Date.parse(e.start_at) ? { day: new Date(Date.parse(e.end_at) - 1).toISOString().slice(0, 10) } : moment(e.end_at));
  return feedOf('EVENTS:', events.filter((e) => times.get(e.name) < 3 || Date.parse(e.start_at) < until).map((e) => ({
    title: e.name, start: start(e), end: end(e), location: e.place || studentPlace(e), url: page(e.url || ''), about: e.description,
  })), { today, tz: validZone(tz), home: validZone(home) });
}

// pauseai.info leaves the place empty for the student meetings. The group's own page puts them in the Prague library.
const studentPlace = (e) => (/Studentsk[ée] PauseAI CZ/i.test(e.name || '') ? 'Prague, Czech Republic' : '');

// AISafety.com's lists of events and training (https://aisafety.com/developers). People there choose every entry, so all of
// them belong on the site. With one REF for each entry, the run can tell when one was passed over. An entry without a day,
// such as "May 2027", is only named, because an event needs a date.
export function catalogFeed(body, { home = '', today = utcToday() } = {}) {
  let rows;
  try { ({ data: rows } = JSON.parse(body)); } catch { /* not JSON */ }
  if (!Array.isArray(rows)) throw new Error('The answer is not a list of entries');
  const named = rows.filter((x) => x?.name);
  // "early 2027" comes with 1 January as its start, which is not the day.
  const about = (x) => clean(x.startDateApprox || x.datesApprox, 60);
  const dated = named.filter((x) => isoTime(x.startDate) && !about(x));
  const word = (x) => [].concat(x ?? []).join(', ');
  const undated = named.filter(about).map((x) => `${clean(x.name, 100)} (${about(x)})`);
  const content = feedOf('LISTED EVENTS:', dated.map((x) => ({
    title: x.name, start: { day: isoTime(x.startDate).day }, end: isoTime(x.endDate) && { day: isoTime(x.endDate).day },
    location: word(x.location), host: word(x.host), url: x.url,
    // The list calls it "Online", "In person" or "Hybrid".
    format: (word(x.mode).toLowerCase().replace('-', ' ').match(/hybrid|in person|online/) || [''])[0],
    type: word(x.type),
    applyBy: String(x.applicationsClose || '').slice(0, 10),
    about: `TYPE: ${word(x.type)}. APPLY BY: ${String(x.applicationsClose || '').slice(0, 10)}. ${word(x.description)}`,
  })), { today, home });
  return { ...content, undated, note: `${content.note}${named.length > dated.length ? `, ${named.length - dated.length} without a day` : ''}` };
}

// The event list of 80,000 Hours (https://jobs.80000hours.org/collections/events), which people there keep. It gives the
// organizer's own page for each event. What it has under effective altruism or biosecurity alone is left out.
// It is a copy, so its times are given as words (time) and not as moments: only an organizer's calendar moves an event.
export const COPIES = ['catalog', 'board', 'tracker']; // lists by others: they copy a date, so they never decide one
const BOARD_TYPE = { talk: 'Talk', conference: 'Conference', workshop: 'Workshop', hackathon: 'Hackathon', advocacy: 'Action' };
export function boardFeed(body, { home = '', today = utcToday() } = {}) {
  let rows;
  try { ({ events: rows } = JSON.parse(body)); } catch { /* not JSON */ }
  if (!Array.isArray(rows)) throw new Error('The answer is not a list of events');
  const events = rows.filter((x) => x?.name && isoTime(x.start_date)?.day && [].concat(x.problem_areas || []).some((a) => /\bAI\b/.test(a)));
  const content = feedOf('LISTED EVENTS:', events.map((x) => {
    const places = [].concat(x.locations || []).filter((p) => !/^remote\b/i.test(p));
    const zones = [].concat(x.time_zones || []).map(validZone).filter(Boolean);
    const at = isoTime(x.starts_at);
    const oneDay = !x.end_date || x.end_date === x.start_date;
    const local = oneDay && zones.length === 1 && at?.ms && localTimes(at.ms, NaN, zones[0]);
    return {
      // "Talk, Pause Is All You Need": the first word is the list's, not the organizer's.
      title: clean(x.name, 200).replace(/^(social|meetup|talk|panel|workshop|conference|discussion|seminar|protest), /i, ''),
      start: { day: x.start_date }, end: isoTime(x.end_date) && { day: x.end_date },
      time: local && local.start === x.start_date ? local.time : '',
      location: places.join('; '), format: x.online ? (places.length ? 'hybrid' : 'online') : 'in person',
      host: [].concat(x.organisations || []).map((o) => o?.name).filter(Boolean).join(', '),
      type: BOARD_TYPE[String(x.category || '').toLowerCase().split(' / ')[0]] || '',
      applyBy: String(x.application_deadline || '').slice(0, 10), url: String(x.url || '').replace(/^http:/, 'https:'), about: x.description,
    };
  }), { today, home });
  return { ...content, note: `${content.note}, ${rows.length - events.length} not about AI` };
}

// The AI Protest Tracker (https://ai-protests.com), which people keep by hand: one <li class="protest"> for each protest.
// A warning on an entry (two dates, the organizer's page is gone) leaves the protest to Claude.
export function trackerFeed(html, { home = '', today = utcToday() } = {}) {
  if (blockedPage(html)) throw new Error('The site showed a browser check instead of the page');
  if (!/class="protests"/.test(html)) throw new Error('The page has no list of protests any more');
  const text = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const items = String(html).split(/<li class="protest\b/).slice(1).map((x) => x.split('</li>')[0]);
  const unread = [];
  const events = items.flatMap((item) => {
    const part = (name) => text(item.match(new RegExp(`class="${name}">([\\s\\S]*?)</(?:span|p)>`))?.[1]);
    const [, url, title] = item.match(/<h3><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/) || [];
    const at = Date.parse(`${part('date')} UTC`);
    if (!title || !/\b20\d\d$/.test(part('date')) || Number.isNaN(at)) { unread.push(text(item).slice(0, 80)); return []; }
    const day = new Date(at).toISOString().slice(0, 10);
    const [, h, m, half] = part('time').match(/^(\d{1,2}):(\d\d) ([AP])M$/) || [];
    const place = placeIn(part('where'));
    const tz = place && zoneAt(place);
    const clock = h && `${String((h % 12) + (half === 'P' ? 12 : 0)).padStart(2, '0')}:${m}`;
    const about = part('details');
    return [{
      title: text(title), url: text(url), start: { day }, end: null, location: part('where'), format: 'in person', host: part('org'), type: 'Protest', about,
      time: clock && tz ? localTimes(momentOf(day, clock, tz), NaN, tz).time : '',
      caution: /⚠/.test(about) ? 'the list has a warning about it: is it on, and on which day?' : '',
    }];
  });
  const content = feedOf('PROTESTS:', events, { today, home });
  if (unread.length) content.problems.push(`${unread.length} protests not read, starting with: ${unread[0]}`);
  return content;
}

// LessWrong and the EA Forum run related software with a public GraphQL API. Their event pages load a few events at a
// time, and the EA Forum shows a browser check to the page reader, so neither can be read as a page.
// The EA Forum team put this exact name on its allow list (24 December 2026), so do not change it or add to it.
export const FORUM_AGENT = 'aisafetyevents.com calendar';
export const FORUM_LIMIT = 300;
const FORUM_FIELDS = '_id title startTime endTime location onlineEvent pageUrl';
export function forumQuery(url, about = true) {
  const fields = FORUM_FIELDS + (about ? ' contents { plaintextDescription }' : '');
  return /lesswrong\.com/.test(url)
    ? `{ posts(selector: { upcomingEvents: {} }, limit: ${FORUM_LIMIT}) { results { ${fields} } } }`
    : `{ posts(input: { terms: { view: "upcomingEvents", limit: ${FORUM_LIMIT} } }) { results { ${fields} } } }`;
}

export async function forumFeed(url, get, { home = '', today = utcToday() } = {}) {
  const ask = async (about) => {
    const res = await get(new URL('/graphql', url).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': FORUM_AGENT },
      body: JSON.stringify({ query: forumQuery(url, about) }),
    });
    const text = await res.text();
    if (blockedPage(text)) throw new Error('The site showed a browser check instead of its API');
    const { data, errors } = JSON.parse(text);
    if (!Array.isArray(data?.posts?.results)) throw new Error('The API gave no list of events: ' + (errors?.[0]?.message || text).slice(0, 150));
    return data.posts.results;
  };
  // The text of each event helps to judge it, but the list matters more than the text.
  const rows = await ask(true).catch((err) => { if (/HTTP 400|gave no list/.test(err.message)) return ask(false); throw err; });
  const content = feedOf('FORUM EVENTS:', rows.filter((r) => r?.title && moment(r.startTime)).map((r) => ({
    title: r.title, start: moment(r.startTime), end: r.endTime ? moment(r.endTime) : null, location: r.location,
    format: r.onlineEvent ? 'online' : '', url: r.pageUrl, about: r.contents?.plaintextDescription,
  })), { home, today });
  if (rows.length >= FORUM_LIMIT) content.problems.push(`More than ${FORUM_LIMIT} events: the later ones were not read`);
  return content;
}

// "2027-01-12T19:00:00+01:00" gives the moment and what the clock shows there; without an offset, only the clock.
export function isoTime(value) {
  const m = String(value || '').match(/^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?)?$/);
  if (!m || Number.isNaN(Date.parse(m[1]))) return null;
  if (!m[2]) return { day: m[1] };
  if (!m[3]) return { day: m[1], clock: m[2] };
  const ms = Date.parse(`${m[1]}T${m[2]}:00${m[3].replace(/^([+-]\d\d)(\d\d)$/, '$1:$2')}`);
  return m[3] === 'Z' ? { ms, tz: '' } : { ms, tz: '', day: m[1], clock: m[2] };
}

// Events in a page's JSON-LD, which Eventbrite organizer pages, Meetup and many event sites publish.
export function structuredEvents(html, base) {
  const out = [];
  const visit = (x) => {
    if (Array.isArray(x)) return x.forEach(visit);
    if (!x || typeof x !== 'object') return undefined;
    const types = [].concat(x['@type'] || []);
    const start = types.some((t) => /Event$|^Hackathon$|^Festival$/.test(t)) && x.name && isoTime(x.startDate);
    if (!start) return Object.values(x).forEach(visit);
    const places = [].concat(x.location || []);
    const mode = String(x.eventAttendanceMode || '');
    const address = places.filter((p) => p?.['@type'] !== 'VirtualLocation').map((p) => {
      const a = p?.address;
      return typeof p === 'string' ? p : [p?.name, ...(typeof a === 'string' ? [a] : [a?.streetAddress, a?.addressLocality, a?.addressRegion, a?.addressCountry?.name || a?.addressCountry])].filter(Boolean).join(', ');
    }).filter(Boolean).join('; ');
    let url = '';
    try { url = new URL([].concat(x.url || x.offers?.url || '')[0] || base, base).href; } catch { /* no usable address */ }
    out.push({
      title: String(x.name), start, end: isoTime(x.endDate), location: address, url,
      host: [].concat(x.organizer || []).map((o) => o?.name || o).filter((o) => typeof o === 'string').join(', '),
      format: /Mixed/.test(mode) ? 'hybrid' : /Online/.test(mode) || (places.length && places.every((p) => p?.['@type'] === 'VirtualLocation')) ? 'online' : /Offline/.test(mode) ? 'in person' : '',
      about: x.description, cancelled: /Cancelled/.test(String(x.eventStatus || '')),
    });
    return undefined;
  };
  for (const m of String(html).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1])); } catch { /* one broken block does not cost the others */ }
  }
  const seen = new Set();
  return out.filter((e) => { const k = `${e.url}|${e.title}|${JSON.stringify(e.start)}`; return !seen.has(k) && seen.add(k); });
}

// The address on an event's own Meetup or Luma page, which carries the event as data. A Meetup feed leaves it out, and an event found by
// hand has no feed. '' when the page gives none, and null when the page does not have this event.
export function pageAddress(html, row) {
  const own = structuredEvents(html, row.url).filter((x) => eventPage(x.url) === eventPage(row.url) && Math.abs(Date.parse(lastDayOf(x.start)) - Date.parse(row.start)) <= 864e5);
  return own.length === 1 ? cleanAddress(own[0].location, row.country) : null;
}

export function structuredFeed(html, { tz = '', home = '', base, today = utcToday() } = {}) {
  if (blockedPage(html)) throw new Error('The site showed a browser check instead of the page');
  const events = structuredEvents(html, base).sort((a, b) => lastDayOf(a.start).localeCompare(lastDayOf(b.start)));
  // Without any event data the page may have changed, which must not pass for "no events".
  if (!events.length && !/application\/ld\+json/i.test(html)) throw new Error('The page has no event data (JSON-LD)');
  return feedOf('EVENT DATA:', events, { today, tz: validZone(tz), home: validZone(home) });
}
