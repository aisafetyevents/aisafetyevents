// Pages written on the server, for search engines, link previews and people who open a shared link:
// /event/<id>, /in/<country>[/<city>], /in/online, /in/world, /by/<organizer>, /action, /developers, /embed and /sitemap.xml. The calendar itself is
// lib/home.html, and homePage adds links to the next events. The page of an event leads to the one of its organizer.
import { eventPasses, feedQuery, googleLink, isOnlineOnly, parseEventTime, parseFilters, placeLabel } from './calendar.js';
import HOME from './home-html.js';
import { areasOf, isNear, nearPlace, suggest } from './geo.js';
import { apiEvent, PARAMS } from './api.js';
import { countryName, placeName, listed, placesIn } from './places.js';
import { isProgram, TYPE_MEANING } from './type.js';
import { cancelled, plainTitle, seriesKey, slug, soonest } from './series.js';
import ACTIONS from '../actions.js';
import ORGS from '../orgs.js';

const SITE = 'https://aisafetyevents.com';
const DAY = 864e5;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isHttps = (u) => /^https:\/\//.test(String(u || ''));
const fmt = (day, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(`${day}T00:00:00Z`));
const longDate = (day) => fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

export { slug };

const withThe = (name) => (/^(USA|UK|Netherlands|Czech Republic|Philippines|United .*|Bay Area)$/.test(name) ? `the ${name}` : name);
export const eventPath = (e) => `/event/${encodeURIComponent(e.id)}`;
export const icsPath = (e) => `/api/events.ics?event=${encodeURIComponent(e.id)}`;
export const placePath = (country, city) => `/in/${encodeURIComponent(slug(country))}${city ? `/${encodeURIComponent(slug(city))}` : ''}`;

// An organization with its own short link keeps that name here: /by/stair.
const orgSlug = (name) => ORGS.find((o) => o.name === name)?.slug || slug(name);
export const orgPath = (name) => `/by/${encodeURIComponent(orgSlug(name))}`;

// Half a day late, so that an evening in the Americas is not over while it is still going on.
const today = (now) => new Date(now - DAY / 2).toISOString().slice(0, 10);
// By day, and within a day in person first, as on the calendar.
const byStart = (a, b) => (a.start === b.start ? isOnlineOnly(a) - isOnlineOnly(b) || a.title.localeCompare(b.title) : a.start < b.start ? -1 : 1);

function dateText(e) {
  if (e.end <= e.start) return longDate(e.start);
  return `${fmt(e.start, { day: 'numeric', month: 'long', year: e.start.slice(0, 4) === e.end.slice(0, 4) ? undefined : 'numeric' })} to ${fmt(e.end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

// The title of an event's page has to stand alone in a chat or a search result, and each date of a repeating event needs its
// own: "Weekly Call · 28 Dec 2026 · Online". The place is left out when the name has it.
function pageTitle(e) {
  const last = fmt(e.end > e.start ? e.end : e.start, { day: 'numeric', month: 'short', year: 'numeric' });
  // Of the first day only what the last one does not say: "12 to 14 Mar 2027", "30 Mar to 2 Apr 2027".
  const sameYear = e.start.slice(0, 4) === e.end.slice(0, 4);
  const first = fmt(e.start, { day: 'numeric', ...(sameYear && e.start.slice(5, 7) === e.end.slice(5, 7) ? {} : { month: 'short' }), ...(sameYear ? {} : { year: 'numeric' }) });
  const date = e.end > e.start ? `${first} to ${last}` : last;
  const place = isOnlineOnly(e) ? 'Online' : e.city || e.country;
  const named = place && `-${slug(plainTitle(e))}-`.includes(`-${slug(place)}-`);
  return [`${cancelled(e) ? 'Cancelled: ' : ''}${plainTitle(e)}`, date, named ? '' : place].filter(Boolean).join(' · ');
}

// Titles and names come from outside, so nothing in them may end the script.
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`;

// Light or dark as chosen on the homepage, with its own lines, so that both always do the same.
const THEME = /<script>\ntry\{var t=localStorage[\s\S]*?<\/script>/.exec(HOME)[0];
export const LOGO = /<svg class="logo"[\s\S]*?<\/svg>/.exec(HOME)[0];

// The date and times in the visitor's style: public/your-time.js.
const SCRIPTS = '<script src="/time.js" defer></script>\n<script src="/your-time.js" defer></script>\n';
const ALERT_SCRIPTS = `${SCRIPTS}<script src="/alerts.js" defer></script>\n`;

function alertForm(e) {
  const city = e && !e.online ? [e.city, e.country].filter(Boolean).join(', ') : '';
  return `<section class="alerts" id="alerts">
<h2>Email me about events near me</h2>
<p class="lead">A note when something new is listed in this area, and a weekly list of what is coming up. Confirm the email first.</p>
<form class="alert-form" id="alert-form" data-source="event" novalidate>
<p><label for="alert-email">Email</label><input id="alert-email" name="email" type="email" maxlength="200" autocomplete="email" required></p>
<p><label for="alert-city">City, state or country</label><input id="alert-city" name="city" type="text" maxlength="80" value="${esc(city)}" autocomplete="off" required></p>
<div id="alert-hits" hidden></div>
<p id="alert-radius-wrap"><label for="alert-radius">Distance</label><select id="alert-radius" name="radius"><option value="40">25 miles</option><option value="80" selected>50 miles</option><option value="161">100 miles</option><option value="402">250 miles</option></select></p>
<p><label for="alert-online">Online events</label><select id="alert-online" name="online"><option value="region" selected>From groups in this region</option><option value="all">From anywhere</option><option value="none">Not at all</option></select></p>
<p><label for="alert-frequency">How often</label><select id="alert-frequency" name="frequency"><option value="both" selected>New events, and a weekly list</option><option value="new">Only new events</option><option value="weekly">Only the weekly list</option></select></p>
<p class="types"><label><input type="checkbox" name="types" value="Meetup" checked> Meetup</label> <label><input type="checkbox" name="types" value="Protest" checked> Protest</label> <label><input type="checkbox" name="types" value="Talk" checked> Talk</label> <label><input type="checkbox" name="types" value="Conference" checked> Conference</label></p>
<p hidden><label>Leave this empty<input name="website" type="text" tabindex="-1" autocomplete="off"></label></p>
<p><button class="alert-go" type="submit">Sign up</button></p>
<p id="alert-msg" role="status" aria-live="polite"></p>
</form>
</section>`;
}
const timeHtml = (e) => `<span data-clock="${isOnlineOnly(e) ? 'online' : 'place'}">${esc(e.time)}</span>`;

function page({ title, description, path, body, index = true, head = '', back = true }) {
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
<meta name="theme-color" content="#ffffff">
${THEME}
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/google-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/page.css">
<script src="/count.js" defer></script>
${head}</head>
<body>
${back ? `<header><a class="home" href="/">${LOGO}AI safety events</a><a class="back" href="/">See the calendar</a></header>
` : ''}<main>
${body}
</main>
<footer><p class="ways"><a href="/action">Take action</a><a href="/in/world">Events by place</a></p><p class="ask"><a href="/#feedback">Missing an event, or a wrong date? Send feedback.</a></p><p>Confirm dates and venues on the organizer’s page.</p><p class="small"><a href="/developers">For developers</a><a href="/">aisafetyevents.com</a></p></footer>
</body>
</html>
`;
}

// Only what is plainly free: "Free for members" or "Free, donations welcome" is not.
const FREE = /^free( of charge| entry| admission)?(, (by approval|(rsvp|registration|sign-up) required))?$/i;

function locationOf(e) {
  const online = { '@type': 'VirtualLocation', url: isHttps(e.url) ? e.url : SITE + eventPath(e) };
  if (isOnlineOnly(e)) return online;
  const place = {
    '@type': 'Place',
    name: e.city || e.country || 'Location to be announced',
    ...(e.city || e.country ? { address: { '@type': 'PostalAddress', ...(e.city ? { addressLocality: e.city } : {}), ...(e.country ? { addressCountry: e.country } : {}) } } : {}),
  };
  return e.online ? [place, online] : place;
}

// Event data in the form Google reads.
export function eventData(e) {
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
    eventAttendanceMode: `https://schema.org/${isOnlineOnly(e) ? 'Online' : e.online ? 'Mixed' : 'Offline'}EventAttendanceMode`,
    location: locationOf(e),
    image: [`${SITE}/share.png`],
    // No "offers": it needs a currency, and listings of free events do not give one.
    ...(FREE.test(e.cost) ? { isAccessibleForFree: true } : {}),
    ...(e.org && e.org !== 'Other' ? { organizer: { '@type': 'Organization', name: e.host || e.org } } : {}),
    description: e.about || summary(e),
    url: SITE + eventPath(e),
  };
}

function summary(e) {
  const host = e.host || (e.org !== 'Other' ? e.org : '');
  return `${cancelled(e) ? 'Cancelled. ' : ''}${dateText(e)}${e.time ? `, ${e.time}` : ''}. ${placeLabel(e)}.${host ? ` Organized by ${host}.` : ''}`;
}

// The dates still to come of an event that repeats, soonest first.
function laterDates(e, events, now) {
  const own = seriesKey(e);
  const later = events.filter((x) => x.start > e.start && x.start >= today(now) && !cancelled(x) && seriesKey(x) === own).sort(byStart);
  return later.filter((x, i) => x.start !== later[i - 1]?.start);
}
const daySpan = (e) => `<span data-day="${esc(e.start)}" data-last="${esc(e.end)}">${esc(dateText(e))}</span>`;

function eventPage(e, events, now) {
  const over = e.end < today(now);
  const later = laterDates(e, events, now);
  // Someone who opens the link of a date that is gone wants the next one. It is then the main button of the page.
  const next = over || cancelled(e) ? later[0] : null;
  const facts = [
    ['Date', dateText(e)], ['Time', e.time], ['Length', e.end > e.start ? '' : e.duration], ['Where', placeLabel(e)], ['Type', e.type], ['Cost', e.cost],
    ['Apply by', e.applyBy ? longDate(e.applyBy) : ''], ['Organizer', e.host || (e.org === 'Other' ? '' : e.org)],
  ].filter(([, v]) => v);
  const at = e.places?.[0] || e; // of two cities the first
  const more = isOnlineOnly(e) ? ['/in/online', 'More online events']
    : at.country ? [placePath(at.country, at.city), `More events in ${withThe(at.city || at.country)}`] : ['/in/world', 'More events'];
  const others = organizersOf(events, now).find((o) => orgSlug(o.name) === orgSlug(e.org))?.live.some((x) => x.id !== e.id);
  const data = over ? null : eventData(e);
  // Online events also show the visitor's own time. The page's own rules for that are in public/time.js.
  const online = isOnlineOnly(e) && e.time && !over;
  const save = over || cancelled(e) ? '' : `
<p class="acts save"><span>Add to calendar</span><a href="${esc(googleLink(e))}" target="_blank" rel="noopener nofollow">Google</a><a href="${esc(icsPath(e))}" rel="nofollow">Apple or Outlook</a></p>`;
  return page({
    title: pageTitle(e),
    description: [summary(e), e.about].filter(Boolean).join(' '),
    path: eventPath(e),
    head: `${data ? jsonLd(data) : ''}${ALERT_SCRIPTS}`,
    body: `<article class="card event">
${cancelled(e) ? '<p class="note">This event is cancelled.</p>\n' : over ? '<p class="note">This event is over.</p>\n' : ''}<h1>${esc(plainTitle(e))}</h1>
${e.about ? `<p class="about">${esc(e.about)}</p>\n` : ''}<dl>${facts.map(([k, v]) => `<dt>${k}</dt>${k === 'Date' ? `<dd data-day="${esc(e.start)}" data-last="${esc(e.end)}">${esc(v)}</dd>` : `<dd>${k === 'Time' ? timeHtml(e) : esc(v)}</dd>`}`).join('')}${online ? `<dt hidden>Your time</dt><dd hidden id="your-time" data-start="${esc(e.start)}" data-end="${esc(e.end)}" data-time="${esc(e.time)}"></dd>` : ''}${later.length && !next ? `<dt>Later dates</dt><dd class="later">${later.slice(0, 3).map((x) => `<a href="${esc(eventPath(x))}">${daySpan(x)}</a>`).join('')}</dd>` : ''}</dl>
<p class="acts">${next ? `<a class="go" href="${esc(eventPath(next))}"><span>Next date: ${daySpan(next)}</span></a>` : ''}${isHttps(e.url) ? `<a${next ? '' : ' class="go"'} href="${esc(e.url)}" rel="noopener nofollow">Event page</a>` : ''}<a href="${esc(more[0])}">${esc(more[1])}</a>${others ? `<a href="${esc(orgPath(e.org))}">More events by ${esc(e.org)}</a>` : ''}</p>${save}
${alertForm(e)}
</article>`,
  });
}

// Courses and programs come after the days, and what began before today comes last, as on the calendar.
const lateness = (e, now) => (e.start < today(now) ? 2 : isProgram(e) ? 1 : 0);
function rows(events, now) {
  const li = (e, when, look) => `<li class="${look || ''}"><a href="${esc(eventPath(e))}"><b>${esc(e.title)}${e.end < today(now) ? ' <span class="past-tag">Past</span>' : ''}</b><span>${[when, ...[placeLabel(e), e.host].filter(Boolean).map(esc)].filter(Boolean).join(' · ')}</span></a></li>`;
  const look = (e) => (isOnlineOnly(e) ? '' : 'irl');
  const [plain, programs, going] = [0, 1, 2].map((n) => events.filter((e) => lateness(e, now) === n));
  const days = [];
  for (const e of plain) {
    const last = days[days.length - 1];
    if (last && last[0] === e.start) last[1].push(e); else days.push([e.start, [e]]);
  }
  const section = (h2, list) => `<section>${h2}\n<ul class="card evs">${list.join('')}</ul></section>`;
  return [
    ...days.map(([day, list]) => section(`<h2 data-day="${esc(day)}">${longDate(day)}</h2>`, list.map((e) => li(e, e.time && timeHtml(e), look(e))))),
    ...(programs.length ? [section('<h2>Courses and programs</h2>', programs.map((e) => li(e, daySpan(e), look(e))))] : []),
    ...(going.length ? [section('<h2>Already under way</h2>', going.map((e) => li(e, daySpan(e), 'going')))] : []),
  ].join('\n');
}

// Where an event in person is: one spot, or one for each city of "Berkeley and London". The Bay Area is a region and no city.
function spotsOf(e) {
  if (isOnlineOnly(e) || !e.country) return [];
  if (e.places?.length) return e.places.map((p) => ({ ...p, at: [p.at], areas: areasOf(e, [p]) }));
  return [{ city: e.city === 'Bay Area' ? '' : e.city, country: e.country, state: e.state, at: e.at || [], areas: e.areas || [] }];
}
const busiest = ([an, a], [bn, b]) => b - a || an.localeCompare(bn);
const countIn = (by, names) => { for (const name of new Set(names)) if (name) by.set(name, (by.get(name) || 0) + 1); };

// { USA: { count, cities: { Berkeley: 3 } } }, USA first, then the busiest.
export function placesOf(events) {
  const by = new Map();
  for (const e of events) {
    const spots = spotsOf(e);
    for (const name of new Set(spots.map((s) => s.country))) {
      const c = by.get(name) || { name, count: 0, cities: new Map() };
      c.count++;
      countIn(c.cities, spots.filter((s) => s.country === name).map((s) => s.city));
      by.set(name, c);
    }
  }
  return [...by.values()].sort((a, b) => (b.name === 'USA') - (a.name === 'USA') || busiest([a.name, a.count], [b.name, b.count]))
    .map((c) => ({ ...c, cities: [...c.cities].sort(busiest) }));
}

// The Bay Area and the states of the USA that have a page, busiest first. linked: a state whose events are all in one city has
// nothing that the page of the city does not have, so nothing leads to it, but its address keeps working.
export function regionsOf(events, now) {
  const from = today(now);
  const region = (place, where, has) => {
    const here = events.map((e) => [e, spotsOf(e).filter(has)]).filter(([, spots]) => spots.length);
    const live = here.filter(([e]) => e.end >= from);
    const cities = new Map();
    for (const [, spots] of live) countIn(cities, spots.map((s) => s.city));
    const name = placeName(place);
    return { place, name, where: where || `in ${name}, USA`, path: placePath('USA', name), has, known: here.length > 0, live: live.map(([e]) => e), cities: [...cities].sort(busiest), linked: live.length > 0 && (!!where || cities.size > 1) };
  };
  const states = new Set(events.flatMap(spotsOf).map((s) => s.state).filter(Boolean));
  return [region('r:USA|Bay Area', 'in the San Francisco Bay Area', (s) => s.areas.includes('Bay Area')), ...[...states].map((name) => region(`s:USA|${name}`, '', (s) => s.state === name))]
    .filter((r) => r.known).sort((a, b) => busiest([a.name, a.live.length], [b.name, b.live.length]));
}

// The organizers that have a page, busiest first: { name, live: its upcoming events, linked }. An event has to name the
// organizer itself, because the name of a source, such as a list of trainings, is not one. Anyone can type any name into the
// public form, so a post makes no page, and does not count towards a place in the sitemap.
export function organizersOf(events, now) {
  const from = today(now);
  const by = new Map();
  for (const e of events) {
    const key = e.org && e.org !== 'Other' ? orgSlug(e.org) : '';
    if (!key) continue;
    const o = by.get(key) || { name: e.org, named: false, own: 0, live: [] };
    if (e.organizer && e.via !== 'post') o.named = true;
    if (e.end >= from) {
      o.live.push(e);
      if (e.via !== 'post') o.own++;
    }
    by.set(key, o);
  }
  return [...by.values()].filter((o) => o.named)
    .map(({ name, own, live }) => ({ name, live: live.sort(byStart), linked: own > 1 }))
    .sort((a, b) => b.live.length - a.live.length || a.name.localeCompare(b.name));
}

// trail: [name, path] of this page and of the pages above it.
function listData(events, trail) {
  const items = (list) => list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, path }));
  const crumbs = items([['AI safety events', '/'], ...trail]).map(({ path, ...x }) => ({ ...x, item: SITE + path }));
  const listed = items(events.map((e) => [e.title, eventPath(e)])).map(({ path, ...x }) => ({ ...x, url: SITE + path }));
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'BreadcrumbList', itemListElement: crumbs },
      ...(listed.length ? [{ '@type': 'ItemList', numberOfItems: listed.length, itemListElement: listed }] : []),
    ],
  };
}

function listPage({ name, title = `AI safety events ${name}`, events, path, calendar, trail, links = '', index = true }, now) {
  const n = events.length;
  const shown = soonest(events);
  const first = soonest(events, 1).sort((a, b) => lateness(a, now) - lateness(b, now)).slice(0, 3).map(plainTitle).join(', ');
  const feed = `webcal://aisafetyevents.com/api/events.ics${calendar}`;
  return page({
    title,
    description: n ? `${n} upcoming AI safety ${n === 1 ? 'event' : 'events'} ${name}: ${first}${n > 3 ? ' and more' : ''}. Meetups, talks, conferences, courses and protests.`
      : `No AI safety events are listed ${name} right now. New ones are added when they are listed.`,
    path,
    index,
    head: jsonLd(listData(shown, trail)) + SCRIPTS,
    body: `<h1>${esc(title)}</h1>
<p class="lead">${n ? `${n} coming up.${shown.length < n ? ' An event that repeats is listed with its next three dates.' : ''}` : 'Nothing is listed here right now.'}</p>
<p class="acts"><a class="go" href="/${esc(calendar)}">Open in the calendar</a><a href="${esc(feed)}">Subscribe</a></p>
${links}${rows(shown, now)}`,
  });
}

const placeLink = ([href, text, n]) => `<a href="${esc(href)}">${esc(text)} <small>${n}</small></a>`;
const folded = (summary, items) => (items.length ? `<details class="more"><summary>${summary}</summary>\n<p class="places">${items.map(placeLink).join('')}</p></details>\n` : '');
// Of many cities the busiest are in view and the rest one tap away, so that the events are not far down on a phone.
const placeLinks = (items, rest = [], label = '') => (items.length ? `<p class="places">${label && `<span>${label}</span>`}${items.map(placeLink).join('')}</p>\n` : '')
  + folded(`${rest.length} more places`, rest);

// The busiest cities within 80 km (50 miles) of a city, also across a border.
function nearbyCities(spot, live) {
  const own = placePath(spot.country, spot.city);
  const by = new Map();
  for (const s of live.flatMap(spotsOf)) {
    if (!s.city || !spot.at.some((at) => isNear(s, { at, km: 80 }))) continue;
    const path = placePath(s.country, s.city);
    if (path === own) continue;
    const c = by.get(path) || [path, s.country === spot.country ? s.city : `${s.city}, ${s.country}`, 0];
    c[2]++;
    by.set(path, c);
  }
  return [...by.values()].sort((a, b) => b[2] - a[2] || a[1].localeCompare(b[1])).slice(0, 4);
}

function placePage(country, city, events, now) {
  const from = today(now);
  const live = events.filter((e) => e.end >= from).sort(byStart);
  if (country === 'online' && !city) {
    return listPage({ name: 'online', events: live.filter((e) => e.online), path: '/in/online', calendar: '?place=%40online', trail: [['Online', '/in/online']] }, now);
  }
  const places = placesOf(live);
  const online = ['/in/online', 'Online', live.filter((e) => e.online).length];
  if (country === 'world' && !city) {
    const links = placeLinks([online, ...places.map((c) => [placePath(c.name), c.name, c.count])]);
    return listPage({ name: 'worldwide', events: live, path: '/in/world', calendar: '', links, trail: [['Worldwide', '/in/world']] }, now);
  }
  const calendar = (place) => `?${new URLSearchParams({ place })}`;
  const whole = (name) => [placePath(name), `All of ${withThe(name)}`, places.find((c) => c.name === name)?.count || 0];
  const cityLinks = (land, cities) => cities.map(([name, n]) => [placePath(land, name), name, n]);
  // Of more than nine cities six are in view.
  const withCities = (before, cities) => { const some = cities.length > 9 ? 6 : cities.length; return placeLinks([...before, ...cities.slice(0, some), online], cities.slice(some)); };
  const regions = country === 'usa' ? regionsOf(events, now) : [];
  const regionLinks = (list) => list.filter((r) => r.linked).map((r) => [r.path, r.name, r.live.length]);

  // Events of the last weeks count too, so that a page does not vanish between two events.
  const isHere = (s) => slug(s.country) === country && (!city || slug(s.city) === city);
  const known = events.flatMap(spotsOf).find(isHere);
  if (known) {
    const path = placePath(known.country, city && known.city);
    const links = city ? placeLinks([whole(known.country), ...regionLinks(regions.filter((r) => r.has(known))), online]) + placeLinks(nearbyCities(known, live), [], 'Nearby')
      : withCities([], cityLinks(known.country, places.find((c) => c.name === known.country)?.cities || [])) + folded('By state', regionLinks(regions.filter((r) => r.place.startsWith('s:'))));
    const here = live.filter((e) => spotsOf(e).some(isHere));
    return listPage({
      name: `in ${city ? `${known.city}, ${known.country}` : withThe(known.country)}`,
      events: here, path, calendar: calendar(city ? `p:${known.country}|${known.city}` : `c:${known.country}`), links, index: here.length > 0,
      trail: [[known.country, placePath(known.country)], ...(city ? [[known.city, path]] : [])],
    }, now);
  }

  const region = regions.find((r) => slug(r.name) === city);
  if (region) {
    const around = regions.filter((r) => r !== region && r.live.some((e) => spotsOf(e).some(region.has)));
    return listPage({
      name: region.where, events: [...region.live].sort(byStart), path: region.path, calendar: calendar(region.place), index: region.linked,
      links: withCities([whole('USA'), ...regionLinks(around)], cityLinks('USA', region.cities)), trail: [['USA', placePath('USA')], [region.name, region.path]],
    }, now);
  }

  // "Berkeley and London, USA" had a page of its own until January 2027. Its links lead to the two cities now.
  const both = events.find((e) => e.places && slug(e.country) === country && slug(e.city) === city);
  if (!both) return null;
  const count = (p) => places.find((c) => c.name === p.country)?.cities.find(([name]) => name === p.city)?.[1] || 0;
  return listPage({
    name: `in ${both.city}`, events: live.filter((e) => e.country === both.country && e.city === both.city), path: placePath(both.country, both.city),
    calendar: calendar(both.places.map((p) => `p:${p.country}|${p.city}`).join(';')), index: false,
    links: placeLinks([...both.places.map((p) => [placePath(p.country, p.city), p.city, count(p)]), online]), trail: [[both.city, placePath(both.country, both.city)]],
  }, now);
}

const eventsOf = (org) => (/\bevents$/i.test(org) ? org : `${org} events`);

function orgPage(key, events, now) {
  const o = organizersOf(events, now).find((x) => orgSlug(x.name) === key);
  if (!o) return null;
  const path = orgPath(o.name);
  return listPage({
    name: `by ${o.name}`, title: eventsOf(o.name),
    events: o.live, path, calendar: `?${feedQuery({ org: o.name, incOnline: true })}`, index: o.linked, trail: [[o.name, path]],
  }, now);
}

const changed = (e) => {
  const at = new Date(e.updatedAt || e.addedAt || NaN);
  return Number.isNaN(at.getTime()) ? '' : at.toISOString();
};

function sitemap(events, now) {
  const live = events.filter((e) => e.end >= today(now)).sort(byStart);
  const paths = ['/', '/in/world', '/in/online', '/action', '/developers', ...placesOf(live).flatMap((c) => [placePath(c.name), ...c.cities.map(([city]) => placePath(c.name, city))]),
    ...regionsOf(events, now).filter((r) => r.linked).map((r) => r.path),
    ...organizersOf(events, now).filter((o) => o.linked).map((o) => orgPath(o.name))];
  // Only events have a date of their own. The other pages change with them, and no row says when.
  const urls = new Map([...paths.map((p) => [p, '']), ...live.map((e) => [eventPath(e), changed(e)])]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...urls].map(([p, at]) => `<url><loc>${esc(SITE + p)}</loc>${at ? `<lastmod>${at}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

// Tools for contacting representatives and signing statements, from actions.js. USA first and the other countries by name,
// as in the location list, then what works anywhere.
function actionPage() {
  const acts = ['Call', 'Email', 'Sign'];
  const countries = [...new Set(ACTIONS.map((a) => a.country))].sort((a, b) => !a - !b || (b === 'USA') - (a === 'USA') || a.localeCompare(b));
  const group = (country) => ACTIONS.filter((a) => a.country === country).sort((a, b) => acts.indexOf(a.act) - acts.indexOf(b.act));
  return page({
    title: 'Take action on AI safety',
    description: 'Call or email your representatives about AI risk, or sign a statement. Tools by country, each with the group that runs it.',
    path: '/action',
    body: `<h1>Take action on AI safety</h1>
<p class="lead">Each tool is run by the group named under it, and being listed is not an endorsement. Most ask for your address, to find who represents you.</p>
${countries.map((c) => `<section><h2>${esc(c || 'Any country')}</h2>
<ul class="card">${group(c).map((a) => `<li><a href="${esc(a.url)}" rel="noopener"><b>${esc(a.title)}</b><span>${esc(a.by)}</span><span>${esc(a.asks)}</span></a></li>`).join('')}</ul></section>`).join('\n')}`,
  });
}

// For people who build the list into another site: the API and the feed, and how far to trust them.
const SAMPLE = {
  id: '2027-03-12-reading-group', title: 'Reading Group', type: 'Meetup', about: 'An open evening to discuss a recent paper on AI control. No preparation needed.', start: '2027-03-12', end: '2027-03-12', time: '18:30–20:00 CET',
  city: 'Berlin', country: 'Germany', online: false, at: [[52.52, 13.41]], host: 'AI Safety Berlin', cost: 'Free', url: 'https://example.org/reading-group',
  organizer: 'AI Safety Berlin', source: 'aisafety.berlin', addedAt: '2027-02-01T09:00:00Z', updatedAt: '2027-02-03T09:00:00Z',
};
const PARAM_MEANING = {
  type: 'One of the types below, or several with commas between them: <code>type=conference,workshop</code>',
  format: '<code>online</code> or <code>in-person</code>. Hybrid events are in both.',
  country: 'A name in English: <code>country=Germany</code>',
  city: 'A name in English: <code>city=Berlin</code>',
  organizer: 'A name: <code>organizer=PauseAI</code>',
  from: 'The first day, such as <code>2027-03-01</code>. Today when not given. The last 45 days are still there.',
  to: 'The last day',
};
const defs = (rows) => `<dl class="defs">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
function developersPage() {
  return page({
    title: 'AI safety events API',
    description: 'JSON API and calendar feed of AI safety events. Filter by type, place, format and date. No key needed.',
    path: '/developers',
    body: `<h1>AI safety events for your site</h1>
<p class="lead">JSON and calendar feeds of the events on this site. No key needed.</p>
<section class="text"><h2>JSON</h2>
<pre><code>${SITE}/api/v1/events</code></pre>
<pre><code>/api/v1/events?type=conference,workshop
/api/v1/events?country=UK&amp;format=in-person&amp;to=2027-06-30</code></pre>
<p>One answer has every event that matches, soonest first. There are no pages to go through.</p>
${defs(PARAMS.map((k) => [`<code>${k}</code>`, PARAM_MEANING[k]]))}
<p>An unknown parameter, type or format, or a day that is not one, gets status 400 and a message, so a typing mistake does not pass for a filter.</p></section>
<section class="text"><h2>Types</h2>
${defs(Object.entries(TYPE_MEANING).map(([k, v]) => [k, esc(v[0].toUpperCase() + v.slice(1))]))}</section>
<section class="text"><h2>An event</h2>
<pre><code>${esc(JSON.stringify(apiEvent(SAMPLE), null, 1))}</code></pre>
<p><code>startDate</code> and <code>endDate</code> are days at the place of the event. <code>startsAt</code> and <code>endsAt</code> are exact, and <code>null</code> when the organizer gives no time or no time zone. <code>latitude</code> and <code>longitude</code> are those of the city, not of the venue. <code>url</code> is the organizer’s page and <code>page</code> is ours.</p>
<p><code>description</code> is one or two sentences that a language model wrote from the organizer’s own text, once, when the event was added. It is <code>null</code> when the organizer says nothing about the event.</p>
<p>A cancelled event stays in the list with <code>"status": "cancelled"</code>. An <code>id</code> stays when a date is corrected. Now and then a listing is replaced by a better one, which has a new <code>id</code>.</p></section>
<section class="text"><h2>Calendar feed</h2>
<pre><code>/api/events.ics?type=talk&amp;place=c:Germany</code></pre>
<p>Choose a place and filters on <a href="/">the calendar</a> and use Subscribe there to get the address.</p></section>
<section class="text"><h2>Embed this list</h2>
<p>A short list of coming events, for another site. Filter with <code>city</code>, <code>country</code>, <code>place</code> or <code>org</code>.</p>
<pre><code>&lt;iframe src="${SITE}/embed?city=Berlin" width="100%" height="480" style="border:0" title="AI safety events in Berlin"&gt;&lt;/iframe&gt;</code></pre>
<p><code>/embed?city=Berlin</code>, <code>/embed?country=Germany</code>, <code>/embed?place=c:Germany</code>. With no filter, the list is worldwide.</p></section>
<section class="text"><h2>Groups</h2>
<pre><code>${SITE}/api/groups</code></pre>
<pre><code>/api/groups?city=Toronto&amp;country=Canada
/api/groups?place=c:Germany
/api/groups?place=n:43.65,-79.38,80|Toronto, Canada</code></pre>
<p>Active AI safety groups near a place. A group is on the list when it is on a public chapter or community page, or when it has an event here that is still to come or ended in the last 90 days. <code>contact</code> is a public email or page, and empty when none is listed. Some rows come from <a href="https://aisafety.com/communities" rel="noopener">AISafety.com</a>, under CC BY 4.0.</p></section>
<section class="text"><h2>How it is kept up to date</h2>
<p>About every half hour a program reads the calendars of AI safety groups, and lists such as those of AISafety.com, LessWrong and the EA Forum. It reads the groups that only have a web page every few hours. <a href="https://github.com/aisafetyevents/aisafetyevents/blob/main/sources.json" rel="noopener">All sources are public</a>. A program picks out the events and their type. What it is not sure of is left out until Claude, an AI model, has opened the page. Dates and times come from the exact times in a calendar feed wherever there is one, and the organizer’s page wins when two sources disagree. Every run also looks for events that moved or were cancelled, and reports sources it could not read and dates that contradict each other in <a href="https://github.com/aisafetyevents/aisafetyevents/issues" rel="noopener">public issues</a>. Anyone can post an event, and it is checked before it is shown.</p>
<p><code>sourcesReadAt</code> in each answer says when the sources were last read. A run in which a quarter of them failed does not count.</p></section>
<section class="text"><h2>What you can count on</h2>
<p>This calendar started on 21 December 2026, so it has no long record yet. Under <code>/api/v1</code> fields may be added, but none is removed, renamed or given another meaning. An answer can be some minutes old, and up to a day old while our database is down. Asking once an hour is enough. Keep your last good copy for the time we do not answer.</p>
<p>Mistakes happen: a wrong type, a date that an organizer changed an hour ago. Link to the organizer’s page, and <a href="/#feedback">tell us</a> what you find.</p></section>
<section class="text"><h2>Credit</h2>
<p>A link to aisafetyevents.com is welcome. Events whose <code>source</code> names AISafety.com come from <a href="https://aisafety.com/developers" rel="noopener">its data</a>, which is under CC BY 4.0 and asks for a credit with a link. The positions of cities are from <a href="https://www.geonames.org/" rel="noopener">GeoNames</a>, under CC BY 4.0 too.</p></section>`,
  });
}

const missing = (what) => page({
  title: 'Not listed', description: what, path: '/', index: false, back: false,
  body: `<h1>Not listed</h1>\n<p class="lead">${esc(what)}</p>\n<p class="acts"><a class="go" href="/">See the calendar</a></p>`,
});

const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function embedEvents(query, events, now) {
  const from = today(now);
  let list = events.filter((e) => e.end >= from && !cancelled(e)).sort(byStart);
  const place = String(query.place || '').trim();
  const city = String(query.city || '').trim();
  const country = String(query.country || '').trim();
  const org = String(query.org || '').trim();
  if (place) list = list.filter((e) => eventPasses(e, parseFilters({ place }, events)));
  if (city) list = list.filter((e) => sameName(e.city, city) || (e.places || []).some((p) => sameName(p.city || p, city)));
  if (country) list = list.filter((e) => sameName(e.country, countryName(country) || country));
  if (org) list = list.filter((e) => sameName(e.org, org) || sameName(e.host, org));
  return soonest(list, 20);
}

function embedPage(query, events, now) {
  const shown = embedEvents(query, events, now);
  const city = String(query.city || '').trim();
  const country = String(query.country || '').trim();
  const where = city || country || '';
  const title = where ? `AI safety events in ${where}` : 'AI safety events';
  const items = shown.map((e) => `<li><a href="${esc(SITE + eventPath(e))}" target="_blank" rel="noopener"><b>${esc(e.title)}</b><span>${esc([dateText(e), placeLabel(e)].filter(Boolean).join(' · '))}</span></a></li>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/page.css">
<style>
body{padding:.75rem 1rem 1rem}
h1{margin:.2rem 0 .6rem;font-size:1.15rem}
.embed-list a{display:block;padding:.55rem 0;border-top:1px solid var(--line);color:inherit}
.embed-list b{display:block;font-weight:500}
.embed-list span{color:var(--muted);font-size:.875rem}
.embed-foot{margin:.8rem 0 0;font-size:.875rem}
</style>
</head>
<body>
<h1>${esc(title)}</h1>
${shown.length ? `<ul class="embed-list">${items}</ul>` : '<p class="lead">No events are listed here right now.</p>'}
<p class="embed-foot"><a href="${SITE}/" target="_blank" rel="noopener">aisafetyevents.com</a></p>
</body>
</html>
`;
}

// The chosen place in words, or '' when it is not known. Its name has to be that of a listed event or of a city in lib/cities.js,
// because anyone can write an address.
function placeWords(place, events) {
  if (place === '@online') return 'online';
  const several = placesIn(place);
  if (several.length > 1) {
    if (!several.every((p) => placeWords(p, events))) return '';
    const names = several.map((p) => nearPlace(p)?.name.split(',')[0] || (p.startsWith('c:') ? withThe(p.slice(2)) : placeName(p)));
    return `${several.some(nearPlace) ? 'in or near' : 'in'} ${listed(names)}`;
  }
  const near = nearPlace(place);
  if (near) return suggest(near.name).some((c) => c.name === near.name) ? `near ${near.name}` : '';
  if (!/^[cspr]:/.test(place) || !events.some((e) => eventPasses(e, { place, incOnline: false }))) return '';
  if (/^r:.*(area|northwest)$/i.test(place)) return `in the ${placeName(place)}, USA`;
  return place.startsWith('c:') ? `in ${withThe(place.slice(2))}` : `in ${placeName(place)}, ${place.slice(2).split('|')[0]}`;
}

// What a link to one view of the calendar says in a chat: { title, description }, or null for the whole calendar.
function viewPreview(query, events, now) {
  const f = parseFilters(query, events);
  const where = placeWords(f.place, events);
  const org = [...ORGS.map((o) => o.name), ...events.map((e) => e.org)].includes(f.org) && f.org !== 'Other' ? f.org : '';
  const endorser = ORGS.find((o) => o.slug === f.endorser)?.name;
  if (!where && !org && !endorser) return null;
  // At a place, the events there. The online ones that the view also has are the same everywhere.
  const next = soonest(events.filter((e) => e.start >= today(now) && !cancelled(e)
    && eventPasses(e, { ...f, org, place: where && f.place, incOnline: f.incOnline && (!where || where === 'online') })).sort(byStart), 1).sort((a, b) => lateness(a, now) - lateness(b, now));
  return {
    title: [org ? eventsOf(org) : 'AI safety events', where, endorser && `endorsed by ${endorser}`].filter(Boolean).join(' '),
    description: next.length ? `Coming up: ${next.slice(0, 3).map((e) => e.title).join(', ')}${next.length > 3 ? ' and more' : ''}.` : '',
  };
}

// The homepage: the calendar, with the next events as plain links in its footer for search engines and for people without
// JavaScript. The places have no links here: the footer leads to /in/world, which has the countries, and those their cities.
// query: the view in the address, such as { place: 'c:Germany' } or { endorsedBy: 'stair' }.
export function homePage(events, now = Date.now(), query = {}) {
  const from = today(now);
  const next = soonest(events.filter((e) => e.start >= from).sort(byStart)).slice(0, 20);
  const block = next.length ? `    <details id="next-events"><summary>Next ${next.length === 1 ? 'event' : `${next.length} events`} as a plain list</summary>
<ul class="next">${next.map((e) => `<li><a href="${esc(eventPath(e))}"><b>${esc(e.title)}</b>${esc([dateText(e), placeLabel(e)].join(' · '))}</a></li>`).join('\n')}</ul></details>` : '';
  const view = viewPreview(query, events, now);
  const say = (html, name, text) => (text ? html.replace(new RegExp(`(<meta property="og:${name}" content=")[^"]*`), (_, tag) => tag + esc(text)) : html);
  return say(say(HOME, 'title', view?.title), 'description', view?.description).replace('<!-- next -->', () => block);
}

// The calendar alone, for when the database does not answer. It loads the events itself, or says that it cannot.
export const bareHome = () => HOME.replace('<!-- next -->', '');

// query: { event } or { country, city } or { org } or { action } or { developers } or { sitemap } or { missing }. Gives { status, type, body }.
export function answer(query, events, now = Date.now()) {
  const html = 'text/html; charset=utf-8';
  if (query.missing) return { status: 404, type: html, body: missing('There is no page at this address.') };
  if (query.action) return { status: 200, type: html, body: actionPage() };
  if (query.developers) return { status: 200, type: html, body: developersPage() };
  if (query.embed) return { status: 200, type: html, body: embedPage(query, events, now) };
  if (query.sitemap) return { status: 200, type: 'application/xml; charset=utf-8', body: sitemap(events, now) };
  if (query.event) {
    const e = events.find((x) => x.id === String(query.event));
    if (e) return { status: 200, type: html, body: eventPage(e, events, now) };
    return { status: 404, type: html, body: missing('This event is not on the calendar. It may have passed, or its listing may have changed.') };
  }
  if (query.org) {
    const body = orgPage(slug(query.org), events, now);
    return body ? { status: 200, type: html, body } : { status: 404, type: html, body: missing('No events are listed for this organizer.') };
  }
  const country = slug(query.country);
  const found = country && placePage(slug(countryName(query.country)), slug(query.city), events, now);
  if (found) return { status: 200, type: html, body: found };
  return { status: 404, type: html, body: missing('No events are listed for this place.') };
}
