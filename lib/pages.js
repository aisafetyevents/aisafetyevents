// Pages written on the server, for search engines, link previews and people who open a shared link:
// /event/<id>, /in/<country>[/<city>], /in/online, /in/world and /sitemap.xml. The calendar itself stays public/index.html.
import { isOnlineOnly, parseEventTime, placeLabel } from './calendar.js';
import { countryName } from './places.js';

const SITE = 'https://aisafetyevents.com';
const DAY = 864e5;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isHttps = (u) => /^https:\/\//.test(String(u || ''));
const fmt = (day, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(`${day}T00:00:00Z`));
const longDate = (day) => fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

const LETTERS = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th' };
export const slug = (name) => String(name || '').toLowerCase().replace(/[øæœßłđðþ]/g, (c) => LETTERS[c])
  .normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

const withThe = (name) => (/^(USA|UK|Netherlands|Czech Republic|Philippines|United .*)$/.test(name) ? `the ${name}` : name);
export const eventPath = (e) => `/event/${encodeURIComponent(e.id)}`;
export const placePath = (country, city) => `/in/${encodeURIComponent(slug(country))}${city ? `/${encodeURIComponent(slug(city))}` : ''}`;

// "Cancelled: Title" is how the pipeline marks a cancelled event.
const cancelled = (e) => /^cancelled:\s*/i.test(e.title);
const plainTitle = (e) => e.title.replace(/^cancelled:\s*/i, '');

// Half a day late, so that an evening in the Americas is not over while it is still going on.
const today = (now) => new Date(now - DAY / 2).toISOString().slice(0, 10);
const byStart = (a, b) => (a.start === b.start ? a.title.localeCompare(b.title) : a.start < b.start ? -1 : 1);

function dateText(e) {
  if (e.end <= e.start) return longDate(e.start);
  return `${fmt(e.start, { day: 'numeric', month: 'long', year: e.start.slice(0, 4) === e.end.slice(0, 4) ? undefined : 'numeric' })} to ${fmt(e.end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

function page({ title, description, path, body, index = true, head = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${esc(SITE + path)}">` : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="website">
<meta property="og:site_name" content="AI Safety Events">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(SITE + path)}">
<meta property="og:image" content="${SITE}/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/page.css">
${head}</head>
<body>
<header><a class="back" href="/">See the calendar</a></header>
<main>
${body}
</main>
<footer><p>Confirm dates and venues on the organizer’s page.</p><p><a href="/in/world">Events by place</a></p><p><a href="/#feedback">Suggest an improvement</a></p><p><a class="mark" href="/">aisafetyevents.com</a></p></footer>
</body>
</html>
`;
}

// Event data in the form Google reads. Only for events people can go to: it does not list events that are only online.
export function eventData(e) {
  if (isOnlineOnly(e) || !e.city) return null;
  const at = parseEventTime(e);
  let start = e.start;
  let end = e.end;
  if (at) {
    // No offset: Google then takes the clock of the event's place, which is what the listing gives.
    start = `${e.start}T${at.start}`;
    if (at.end) end = `${e.end === e.start && at.end < at.start ? nextDay(e.end) : e.end}T${at.end}`;
    else if (e.end === e.start) end = '';
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: plainTitle(e),
    startDate: start,
    ...(end ? { endDate: end } : {}),
    eventStatus: `https://schema.org/${cancelled(e) ? 'EventCancelled' : 'EventScheduled'}`,
    location: {
      '@type': 'Place',
      name: e.city,
      address: { '@type': 'PostalAddress', addressLocality: e.city, ...(e.country ? { addressCountry: e.country } : {}) },
    },
    ...(e.org && e.org !== 'Other' ? { organizer: { '@type': 'Organization', name: e.host || e.org } } : {}),
    description: summary(e),
    url: SITE + eventPath(e),
  };
}

function summary(e) {
  const host = e.host || (e.org !== 'Other' ? e.org : '');
  return `${cancelled(e) ? 'Cancelled. ' : ''}${dateText(e)}${e.time ? `, ${e.time}` : ''}. ${placeLabel(e)}.${host ? ` Organized by ${host}.` : ''}`;
}

function eventPage(e, now) {
  const over = e.end < today(now);
  const facts = [
    ['Date', dateText(e)], ['Time', e.time], ['Length', e.end > e.start ? '' : e.duration], ['Where', placeLabel(e)], ['Type', e.type], ['Cost', e.cost],
    ['Apply by', e.applyBy ? longDate(e.applyBy) : ''], ['Organizer', e.host || (e.org === 'Other' ? '' : e.org)],
  ].filter(([, v]) => v);
  const more = isOnlineOnly(e) ? ['/in/online', 'More online events']
    : e.country ? [placePath(e.country, e.city), `More events in ${e.city || withThe(e.country)}`] : ['/in/world', 'More events'];
  const data = over ? null : eventData(e);
  // Online events also show the visitor's own time. The page's own rules for that are in public/time.js.
  const online = isOnlineOnly(e) && e.time && !over;
  return page({
    title: `${plainTitle(e)}${isOnlineOnly(e) ? '' : e.city ? `, ${e.city}` : ''}${cancelled(e) ? ' (cancelled)' : ''}`,
    description: summary(e),
    path: eventPath(e),
    head: `${data ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n` : ''}${online ? '<script src="/time.js" defer></script>\n<script src="/your-time.js" defer></script>\n' : ''}`,
    body: `<article class="card event">
${cancelled(e) ? '<p class="note">This event is cancelled.</p>\n' : over ? '<p class="note">This event is over.</p>\n' : ''}<h1>${esc(plainTitle(e))}</h1>
<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}${online ? `<dt hidden>Your time</dt><dd hidden id="your-time" data-start="${esc(e.start)}" data-end="${esc(e.end)}" data-time="${esc(e.time)}"></dd>` : ''}</dl>
<p class="acts">${isHttps(e.url) ? `<a class="go" href="${esc(e.url)}" rel="noopener nofollow">Organizer’s page</a>` : ''}<a href="${esc(more[0])}">${esc(more[1])}</a></p>
</article>`,
  });
}

function rows(events) {
  const days = [];
  for (const e of events) {
    const last = days[days.length - 1];
    if (last && last[0] === e.start) last[1].push(e); else days.push([e.start, [e]]);
  }
  return days.map(([day, list]) => `<section><h2>${longDate(day)}</h2>
<ul class="card">${list.map((e) => `<li><a href="${esc(eventPath(e))}"><b>${esc(e.title)}</b><span>${esc([e.time, placeLabel(e), e.host].filter(Boolean).join(' · '))}</span></a></li>`).join('')}</ul></section>`).join('\n');
}

// { USA: { count, cities: { Berkeley: 3 } } }, the busiest first.
export function placesOf(events) {
  const by = new Map();
  for (const e of events) {
    if (!e.country || isOnlineOnly(e)) continue;
    const c = by.get(e.country) || { name: e.country, count: 0, cities: new Map() };
    c.count++;
    if (e.city) c.cities.set(e.city, (c.cities.get(e.city) || 0) + 1);
    by.set(e.country, c);
  }
  const busiest = ([an, a], [bn, b]) => b - a || an.localeCompare(bn);
  return [...by.values()].sort((a, b) => busiest([a.name, a.count], [b.name, b.count]))
    .map((c) => ({ ...c, cities: [...c.cities].sort(busiest) }));
}

function listPage({ name, events, path, calendar, links = '', index = true }) {
  const n = events.length;
  const title = `AI safety events ${name}`;
  const first = events.slice(0, 3).map(plainTitle).join(', ');
  const feed = `webcal://aisafetyevents.com/api/events.ics${calendar}`;
  return page({
    title,
    description: n ? `${n} upcoming AI safety ${n === 1 ? 'event' : 'events'} ${name}: ${first}${n > 3 ? ' and more' : ''}. Meetups, talks, conferences, courses and protests.`
      : `No AI safety events are listed ${name} right now. New ones appear here as soon as they are announced.`,
    path,
    index,
    body: `<h1>${esc(title)}</h1>
<p class="lead">${n ? `${n} coming up.` : 'Nothing is listed here right now.'}</p>
<p class="acts"><a class="go" href="/${esc(calendar)}">Open in the calendar</a><a href="${esc(feed)}">Subscribe</a></p>
${links}${rows(events)}`,
  });
}

const placeLinks = (items) => (items.length ? `<p class="places">${items.map(([href, text, n]) => `<a href="${esc(href)}">${esc(text)} <small>${n}</small></a>`).join('')}</p>\n` : '');

function placePage(country, city, events, now) {
  const from = today(now);
  const live = events.filter((e) => e.end >= from).sort(byStart);
  if (country === 'online' && !city) {
    return listPage({ name: 'online', events: live.filter((e) => e.online), path: '/in/online', calendar: '?place=%40online' });
  }
  if (country === 'world' && !city) {
    const places = placesOf(live);
    const links = placeLinks([['/in/online', 'Online', live.filter((e) => e.online).length], ...places.map((c) => [placePath(c.name), c.name, c.count])]);
    return listPage({ name: 'worldwide', events: live, path: '/in/world', calendar: '', links });
  }
  // Events of the last weeks count too, so that a page does not vanish between two events.
  const known = events.find((e) => !isOnlineOnly(e) && slug(e.country) === country && (!city || slug(e.city) === city));
  if (!known) return null;
  const here = live.filter((e) => !isOnlineOnly(e) && slug(e.country) === country && (!city || slug(e.city) === city));
  const place = city ? `p:${known.country}|${known.city}` : `c:${known.country}`;
  const inCountry = placesOf(live).find((c) => c.name === known.country);
  const links = placeLinks([
    ...(city ? [[placePath(known.country), `All of ${withThe(known.country)}`, inCountry?.count || 0]]
      : (inCountry?.cities || []).map(([name, n]) => [placePath(known.country, name), name, n])),
    ['/in/online', 'Online', live.filter((e) => e.online).length],
  ]);
  return listPage({
    name: `in ${city ? `${known.city}, ${known.country}` : withThe(known.country)}`,
    events: here, path: placePath(known.country, city && known.city), calendar: `?${new URLSearchParams({ place })}`, links, index: here.length > 0,
  });
}

function sitemap(events, now) {
  const live = events.filter((e) => e.end >= today(now)).sort(byStart);
  const paths = ['/', '/in/world', '/in/online',
    ...placesOf(live).flatMap((c) => [placePath(c.name), ...c.cities.map(([city]) => placePath(c.name, city))]), ...live.map(eventPath)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...new Set(paths)].map((p) => `<url><loc>${esc(SITE + p)}</loc></url>`).join('\n')}
</urlset>
`;
}

const missing = (what) => page({
  title: 'Not listed', description: what, path: '/', index: false,
  body: `<h1>Not listed</h1>\n<p class="lead">${esc(what)}</p>\n<p class="acts"><a class="go" href="/">See the calendar</a><a href="/in/world">Events by place</a></p>`,
});

// query: { event } or { country, city } or { sitemap }. Gives { status, type, body }.
export function answer(query, events, now = Date.now()) {
  const html = 'text/html; charset=utf-8';
  if (query.sitemap) return { status: 200, type: 'application/xml; charset=utf-8', body: sitemap(events, now) };
  if (query.event) {
    const e = events.find((x) => x.id === String(query.event));
    if (e) return { status: 200, type: html, body: eventPage(e, now) };
    return { status: 404, type: html, body: missing('This event is not on the calendar. It may have passed, or its listing may have changed.') };
  }
  const country = slug(query.country);
  const found = country && placePage(slug(countryName(query.country)), slug(query.city), events, now);
  if (found) return { status: 200, type: html, body: found };
  return { status: 404, type: html, body: missing('No events are listed for this place.') };
}
