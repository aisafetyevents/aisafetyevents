// Counts how much the site is used, without knowing by whom. A day has one number for each thing counted (usage_daily). So that
// nobody counts twice in a day, a keyed hash of the connection, the browser and the day is kept until the day is over
// (usage_seen): no address, no cookie, and nothing that links one day to the next.
import { createHmac } from 'node:crypto';
import { sql } from './db.js';
import { isProduction } from './host.js';
import { esc, secret } from './mail.js';

const SEEN_A_DAY = 20000; // more than this is not visitors, and must not fill the database
const DAY = 864e5;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

const BOT = /bot\b|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|uptime|externalhit|live check/i;
const agentOf = (req) => String(req.headers['user-agent'] || '');
const ipOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
const hostName = (s) => {
  const host = String(s || '').toLowerCase().replace(/^www\./, '');
  return host.length <= 80 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : '';
};
const isOwn = (host) => host === 'aisafetyevents.com';

const PAGES = [
  [/^\/$/, 'Calendar'], [/^\/event\/./, 'Event pages'], [/^\/in\/./, 'Place pages'], [/^\/by\/./, 'Organizer pages'],
  [/^\/action\/?$/, 'Take action'], [/^\/developers\/?$/, 'For developers'],
];

// Each of these gives what to count: { who, always, once }. "once" counts for the first time today that "who" is seen.
export function pageView(req, body) {
  const agent = agentOf(req);
  if (!agent || BOT.test(agent)) return null;
  const name = PAGES.find(([path]) => path.test(String(body?.path || '')))?.[1] || 'Other addresses';
  const from = hostName(body?.from);
  return { who: ['visitor', ipOf(req), agent], always: [['page', name]], once: [['visit', ''], ...(from && !isOwn(from) ? [['from', from]] : [])] };
}

export function feedRead(req) {
  const agent = agentOf(req);
  if (BOT.test(agent) || req.query?.event) return null;
  const app = /google-calendar/i.test(agent) ? 'Google Calendar'
    : /microsoft|outlook|exchange/i.test(agent) ? 'Outlook'
      : /dataaccessd|calendaragent|calendarstore|^(ios|ipados|macos|mac os x|mac_os_x)\//i.test(agent) ? 'Apple Calendar'
        : /^mozilla/i.test(agent) && !/thunderbird/i.test(agent) ? '' : 'Other apps';
  if (!app) return null; // someone looked at the file in a browser
  // Google and Outlook read from many machines of their own, so there the address of the feed tells subscriptions apart.
  const own = app === 'Google Calendar' || app === 'Outlook' ? '' : ipOf(req);
  return { who: ['feed', app, own, JSON.stringify(req.query || {})], always: [], once: [['feed', app]] };
}

export function apiCall(req) {
  const agent = agentOf(req);
  if (BOT.test(agent)) return null;
  let origin = '';
  try { origin = hostName(new URL(req.headers.origin).hostname); } catch { /* a server sends none */ }
  const tool = /^[a-z][a-z0-9._-]{0,39}/i.exec(agent)?.[0].toLowerCase() || 'unnamed';
  const name = origin || (tool === 'mozilla' ? 'a browser' : tool);
  return { who: ['api', ipOf(req), name], always: [['api', '']], once: [['caller', name]] };
}

const TABLES = [
  `create table if not exists usage_daily (day date not null, what text not null, name text not null, n int not null, primary key (day, what, name))`,
  `create table if not exists usage_seen (day date not null, hash text not null, primary key (day, hash))`,
];
// The first use makes the tables, so nobody has to run the setup for it.
async function withTables(run, q) {
  try {
    return await run();
  } catch (err) {
    if (err.code !== '42P01') throw err;
    await q([TABLES[0]]);
    await q([TABLES[1]]);
    return run();
  }
}

export async function store({ who, always, once }, now = Date.now(), q = sql()) {
  const day = dayOf(now);
  const hash = createHmac('sha256', secret()).update(JSON.stringify(['usage', day, ...who])).digest('hex').slice(0, 32);
  const rows = JSON.stringify([...always.map(([what, name]) => ({ what, name, once: false })), ...once.map(([what, name]) => ({ what, name, once: true }))]);
  await withTables(() => q`
    with old as (delete from usage_seen where day < ${day}::date),
    fresh as (
      insert into usage_seen (day, hash) select ${day}::date, ${hash}
      where (select count(*) from usage_seen where day = ${day}::date) < ${SEEN_A_DAY}
      on conflict do nothing returning hash)
    insert into usage_daily (day, what, name, n)
    select ${day}::date, r.what, r.name, 1 from json_to_recordset(${rows}::json) as r(what text, name text, once boolean)
    where not r.once or exists (select 1 from fresh)
    order by r.what, r.name
    on conflict (day, what, name) do update set n = usage_daily.n + 1`, q);
}

// Counting never breaks or holds up an answer. Only the live site counts: previews and tests use the same code.
export async function count(what) {
  if (!what || !isProduction()) return;
  let timer;
  const late = new Promise((done) => { timer = setTimeout(done, 1500); });
  await Promise.race([store(what).catch((err) => console.error('count failed:', err.message)), late]);
  clearTimeout(timer);
}

export const readUsage = (now = Date.now(), q = sql()) => withTables(() => q`
  select to_char(day, 'YYYY-MM-DD') as day, what, name, n from usage_daily
  where day >= ${dayOf(now - 14 * DAY)}::date and what <> 'report' order by day`, q);

// True for one caller at most every five days, so that calling the address again sends no second email.
export async function claimReport(now = Date.now(), q = sql()) {
  const rows = await withTables(() => q`
    insert into usage_daily (day, what, name, n) select ${dayOf(now)}::date, 'report', '', 1
    where not exists (select 1 from usage_daily where what = 'report' and day > ${dayOf(now - 5 * DAY)}::date)
    on conflict do nothing returning day`, q);
  return rows.length > 0;
}
export const unclaimReport = (now = Date.now(), q = sql()) => q`delete from usage_daily where what = 'report' and day = ${dayOf(now)}::date`;

// The last seven whole days beside the seven before. Days are those of UTC.
export function summary(rows, now = Date.now()) {
  const week = (from) => Array.from({ length: 7 }, (_, i) => dayOf(now - (from - i) * DAY));
  const days = week(7);
  const total = (what, among) => rows.filter((r) => r.what === what && among.includes(r.day)).reduce((s, r) => s + r.n, 0);
  const names = (what) => {
    const sums = {};
    for (const r of rows) if (r.what === what && days.includes(r.day)) sums[r.name] = (sums[r.name] || 0) + r.n;
    return Object.entries(sums).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const both = (what) => ({ now: total(what, days), before: total(what, week(14)) });
  return {
    first: rows[0]?.day || '',
    days: days.map((day) => [day, total('visit', [day])]),
    today: total('visit', [dayOf(now)]),
    visits: both('visit'), pages: both('page'), api: both('api'),
    byPage: names('page'), from: names('from'), callers: names('caller'),
    // An app that subscribes comes back day after day, so its busiest day is closest to the number of subscriptions.
    feeds: names('feed').map(([name]) => [name, Math.max(...rows.filter((r) => r.what === 'feed' && r.name === name && days.includes(r.day)).map((r) => r.n))]),
  };
}

const number = (n) => n.toLocaleString('en-US');
const dayName = (day) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${day}T00:00:00Z`));

// The same for the email and the page, so its styles are on the elements.
export function reportHtml(s) {
  const grey = 'color:#5f6368';
  const h2 = (text) => `<h2 style="font-size:17px;font-weight:500;margin:28px 0 4px">${text}</h2>`;
  const table = (list) => `<table style="border-collapse:collapse;width:100%">${list.map(([name, n]) => `<tr><td style="padding:4px 12px 4px 0;overflow-wrap:anywhere">${esc(name)}</td><td style="padding:4px 0;text-align:right;width:5em">${number(n)}</td></tr>`).join('')}</table>`;
  const part = (title, note, list, none) => `${h2(title)}<p style="${grey};margin:0 0 6px">${note}</p>${list.length ? table(list.slice(0, 10)) : `<p style="margin:0">${none}</p>`}`;
  const compared = (x) => `${number(x.now)} <span style="${grey}">(${number(x.before)} the week before)</span>`;
  return `<div style="font:16px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1f1f1f;max-width:520px">
<h1 style="font-size:22px;font-weight:500;margin:0 0 12px">Use of aisafetyevents.com</h1>
<p style="margin:0">${dayName(s.days[0][0])} to ${dayName(s.days[6][0])}${s.first && s.first > s.days[0][0] ? `. Counting began on ${dayName(s.first)}` : ''}.</p>
<p style="margin:12px 0 0"><b>Visits:</b> ${compared(s.visits)}<br><b>Pages opened:</b> ${compared(s.pages)}<br><b>Visits so far today:</b> ${number(s.today)}</p>
<p style="${grey};margin:6px 0 0">Someone who comes on three days makes three visits. Your own visits count too; known bots do not.</p>
${h2('Visits by day')}${table(s.days.map(([day, n]) => [dayName(day), n]))}
${part('Calendar subscriptions', 'Calendar apps that read the feed, on the busiest day. Google and Outlook read a feed once for all its subscribers, so there can be more people.', s.feeds, 'None yet.')}
${part('Where visits came from', 'Only when the other site says so. Apps and typed addresses do not.', s.from, 'No other site yet.')}
${part('What people opened', 'Times opened.', s.byPage, 'Nothing yet.')}
${part('Sites and programs using the API', `At least ${number(s.api.now)} requests (${number(s.api.before)} the week before). Answers from a stored copy are not counted. The numbers are callers, added up over the days.`, s.callers, 'None yet.')}
</div>`;
}
