// Location email alerts: who signed up, which events match, and the mail those people get.
import { randomUUID } from 'node:crypto';
import { eventPasses } from './calendar.js';
import { listedEvents } from './listed.js';
import { TYPES, typeName } from './type.js';
import { placeKey, placeName, placesIn } from './places.js';
import { nearPlace, pointsOf, searchPlaces } from './geo.js';
import { esc, mailAddress, sendTo, sign, siteUrl, verify } from './mail.js';

export const EMAIL = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;
export const RADII_KM = [40, 80, 161, 402]; // 25, 50, 100 and 250 miles
export const DEFAULT_KM = 80;
export const FREQUENCIES = ['both', 'new', 'weekly'];
export const ONLINE = ['none', 'region', 'all'];
const BATCH_MS = 2 * 60 * 60 * 1000;
const CONFIRM_MS = 48 * 60 * 60 * 1000;
const WEEK_MS = 6 * 24 * 60 * 60 * 1000;

export const milesOf = (km) => Math.round(Number(km) / 1.609);
export const kmOfMiles = (miles) => RADII_KM.find((km) => milesOf(km) === Number(miles)) || DEFAULT_KM;

export function token(id, action, exp = '') {
  return sign(id, exp ? `${action}|${exp}` : action);
}
export function checkToken(id, action, sig, exp = '') {
  if (exp && Date.now() > Number(exp)) return false;
  return verify(id, exp ? `${action}|${exp}` : action, sig);
}

export function links(id) {
  const base = siteUrl();
  const unsubExp = String(Date.now() + 400 * 24 * 60 * 60 * 1000);
  return {
    confirm: (exp) => `${base}/alerts/confirm?id=${encodeURIComponent(id)}&exp=${exp}&sig=${token(id, 'confirm', exp)}`,
    manage: `${base}/alerts/manage?id=${encodeURIComponent(id)}&sig=${token(id, 'manage')}`,
    unsubscribe: `${base}/alerts/unsubscribe?id=${encodeURIComponent(id)}&exp=${unsubExp}&sig=${token(id, 'unsubscribe', unsubExp)}`,
    blast: `${base}/alerts/send?sig=${token('alerts', 'admin')}`,
  };
}

export function areaLabel(place, radiusKm) {
  const near = nearPlace(place);
  if (near) return `within ${milesOf(near.km)} miles of ${near.name.split(',')[0]}`;
  const names = placesIn(place).map(placeName);
  return names.length ? names.join(', ') : 'everywhere';
}

// Turn what the form sent into a stored place. A city needs a radius; a country, state or named region does not.
export function readArea({ place, city, country, lat, lon, radius, kind }) {
  const given = placeKey(String(place || ''));
  if (given && (/^[csr]:/.test(given) || nearPlace(given))) {
    const near = nearPlace(given);
    if (near) {
      const km = RADII_KM.includes(Number(radius)) ? Number(radius) : near.km;
      return { place: `n:${near.at[0]},${near.at[1]},${km}|${near.name}`, radiusKm: km, label: areaLabel(`n:${near.at[0]},${near.at[1]},${km}|${near.name}`, km) };
    }
    return { place: given, radiusKm: null, label: areaLabel(given) };
  }
  const q = String(city || '').trim();
  if (!q) return null;
  const found = searchPlaces(q);
  if (kind === 'country' || (!kind && found.countries[0] && !found.cities.length)) {
    const name = found.countries.find((c) => c.toLowerCase() === q.toLowerCase()) || found.countries[0];
    if (!name) return null;
    return { place: `c:${name}`, radiusKm: null, label: name };
  }
  if (kind === 'state' || found.states[0]) {
    const name = found.states.find((s) => s.toLowerCase() === q.toLowerCase()) || (kind === 'state' ? found.states[0] : '');
    if (name) return { place: `s:USA|${name}`, radiusKm: null, label: name };
  }
  if (kind === 'area' || found.areas[0]) {
    const name = found.areas.find((a) => a.toLowerCase() === q.toLowerCase()) || (kind === 'area' ? found.areas[0] : '');
    if (name) return { place: `r:USA|${name}`, radiusKm: null, label: name };
  }
  const hit = found.cities.find((c) => c.name.toLowerCase() === q.toLowerCase()) || found.cities[0];
  const atLat = Number(lat), atLon = Number(lon);
  const use = hit || (Number.isFinite(atLat) && Number.isFinite(atLon) ? { name: q.includes(',') ? q : `${q}${country ? `, ${country}` : ''}`, lat: atLat, lon: atLon } : null);
  if (!use) return null;
  const km = RADII_KM.includes(Number(radius)) ? Number(radius) : DEFAULT_KM;
  const placeValue = `n:${use.lat},${use.lon},${km}|${use.name}`;
  return { place: placeValue, radiusKm: km, label: areaLabel(placeValue, km) };
}

export function readPrefs(body = {}) {
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || email.length > 200 || !EMAIL.test(email)) return { error: 'Write your email address, such as name@example.com.' };
  const area = readArea(body);
  if (!area) return { error: 'Choose a city, a state or a country from the list.' };
  const types = [...new Set((Array.isArray(body.types) ? body.types : String(body.types || '').split(',')).map(typeName).filter(Boolean))];
  const online = ONLINE.includes(body.online) ? body.online : 'region';
  const frequency = FREQUENCIES.includes(body.frequency) ? body.frequency : 'both';
  return { email, ...area, types, online, frequency, source: String(body.source || 'site').slice(0, 40) };
}

export function filtersOf(sub) {
  const types = Array.isArray(sub.types) ? sub.types : [];
  return {
    place: sub.place,
    incOnline: sub.online !== 'none',
    ...(sub.online === 'region' ? { part: 'region' } : {}),
    ...(types.length ? { types } : {}),
  };
}

export function eventsFor(sub, events, { from, to, addedAfter } = {}) {
  const filters = filtersOf(sub);
  return events.filter((e) => {
    if (from && e.end < from) return false;
    if (to && e.start > to) return false;
    if (addedAfter && !(e.addedAt && new Date(e.addedAt).getTime() > addedAfter)) return false;
    if (/^cancelled:/i.test(e.title)) return false;
    return eventPasses(e, filters);
  }).sort((a, b) => (a.start === b.start ? a.title.localeCompare(b.title) : a.start < b.start ? -1 : 1));
}

const dayText = (day) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`));
const placeOf = (e) => (e.online && !e.city ? 'Online' : [e.city, e.country].filter(Boolean).join(', ') || 'Online');

function eventRows(events) {
  return events.map((e) => {
    const href = `${siteUrl()}/event/${encodeURIComponent(e.id)}`;
    return `<tr><td style="padding:10px 0;border-top:1px solid #dadce0;vertical-align:top">
<a href="${esc(href)}" style="color:#0b57d0;text-decoration:none;font-weight:500">${esc(e.title)}</a>
<div style="color:#5f6368;font-size:14px">${esc([dayText(e.start), e.time, placeOf(e), e.type].filter(Boolean).join(' · '))}</div>
</td></tr>`;
  }).join('');
}

function foot(sub) {
  const { manage, unsubscribe } = links(sub.id);
  return `<p style="color:#5f6368;font-size:13px;margin:24px 0 0">AI Safety Events · ${esc(mailAddress())}<br>
You asked for mail about events ${esc(sub.place_label || areaLabel(sub.place, sub.radius_km))}.
<a href="${esc(manage)}" style="color:#0b57d0">Manage preferences</a> ·
<a href="${esc(unsubscribe)}" style="color:#0b57d0">Unsubscribe</a></p>`;
}

function wrap(inner) {
  return `<div style="font:16px/1.5 'Google Sans',Segoe UI,sans-serif;color:#1f1f1f;max-width:560px">${inner}</div>`;
}

export function confirmMail(sub) {
  const exp = String(Date.now() + CONFIRM_MS);
  const href = links(sub.id).confirm(exp);
  return {
    subject: 'Confirm email alerts from AI Safety Events',
    html: wrap(`<p>Confirm this address to get email about AI safety events ${esc(sub.place_label)}.</p>
<p><a href="${esc(href)}" style="display:inline-block;background:#0b57d0;color:#fff;padding:12px 18px;border-radius:999px;text-decoration:none">Confirm</a></p>
<p style="color:#5f6368;font-size:13px">The link lasts two days. If you did not ask for this, ignore the email.</p>
${foot(sub)}`),
    headers: listHeaders(sub),
  };
}

export function welcomeMail(sub) {
  return {
    subject: `You will get events ${sub.place_label}`,
    html: wrap(`<p>This address is confirmed. You will get email about AI safety events ${esc(sub.place_label)}.</p>
<p>${esc(frequencyText(sub.frequency))}</p>
${foot(sub)}`),
    headers: listHeaders(sub),
  };
}

export function eventsMail(sub, events, kind) {
  const n = events.length;
  const subject = kind === 'weekly'
    ? `${n} upcoming ${n === 1 ? 'event' : 'events'} ${sub.place_label}`
    : kind === 'blast'
      ? `Announcement: events ${sub.place_label}`
      : `${n} new ${n === 1 ? 'event' : 'events'} ${sub.place_label}`;
  const lead = kind === 'weekly' ? 'Coming up near you:' : kind === 'blast' ? 'A note from AI Safety Events:' : 'New on the calendar:';
  return {
    subject,
    html: wrap(`<p>${lead}</p><table style="border-collapse:collapse;width:100%">${eventRows(events)}</table>
<p style="margin:16px 0 0"><a href="${esc(siteUrl())}/?place=${encodeURIComponent(sub.place)}" style="color:#0b57d0">See them on the calendar</a></p>
${foot(sub)}`),
    headers: listHeaders(sub),
  };
}

export function blastMail(sub, { subject, message, events }) {
  const extra = events?.length ? `<table style="border-collapse:collapse;width:100%">${eventRows(events)}</table>` : '';
  return {
    subject: String(subject || 'AI Safety Events').slice(0, 120),
    html: wrap(`<p style="white-space:pre-wrap">${esc(message)}</p>${extra}${foot(sub)}`),
    headers: listHeaders(sub),
  };
}

export function frequencyText(frequency) {
  if (frequency === 'new') return 'You asked for a note when a new event is listed, batched so several become one email.';
  if (frequency === 'weekly') return 'You asked for a weekly list of upcoming events.';
  return 'You asked for a note when a new event is listed, and a weekly list of upcoming events.';
}

function listHeaders(sub) {
  const { unsubscribe } = links(sub.id);
  return {
    'List-Unsubscribe': `<${unsubscribe}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export async function deliver(sub, mail, key) {
  return sendTo({ to: sub.email, subject: mail.subject, html: mail.html, headers: mail.headers, idempotencyKey: key });
}

export function newId() {
  return randomUUID();
}

export function dueNew(event, now = Date.now()) {
  const added = event.addedAt ? new Date(event.addedAt).getTime() : 0;
  return added && now - added >= BATCH_MS;
}

export function dueDigest(sub, now = Date.now()) {
  if (!sub.last_digest_at) return true;
  return now - new Date(sub.last_digest_at).getTime() >= WEEK_MS;
}

export function wantsNew(sub) {
  return sub.frequency === 'new' || sub.frequency === 'both';
}
export function wantsWeekly(sub) {
  return sub.frequency === 'weekly' || sub.frequency === 'both';
}

export { listedEvents, TYPES, pointsOf };
