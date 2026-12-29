import test from 'node:test';
import assert from 'node:assert/strict';
import count from '../api/count.js';
import usage from '../api/usage.js';
import { sign } from '../lib/mail.js';
import { apiCall, feedRead, pageView, reportHtml, summary } from '../lib/usage.js';

Object.assign(process.env, {
  DATABASE_URL: 'postgresql://u:p@db.example.org/x', REVIEW_SECRET: 'test', RESEND_API_KEY: 'test', OWNER_EMAIL: 'owner@example.org',
});
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1';
const ask = (agent, more = {}) => ({ headers: { 'user-agent': agent, 'x-forwarded-for': '203.0.113.9', ...more.headers }, query: more.query || {} });

// Stands in for the database and Resend, both of which are reached with fetch.
async function call(handler, req, { env = 'production', claim = true, mail = 200, down = false } = {}) {
  const out = { queries: [], mails: [] };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const data = JSON.parse(init.body);
    if (String(url).includes('api.resend.com')) { out.mails.push(data); return new Response('{}', { status: mail }); }
    out.queries.push(data);
    if (down) throw new Error('down');
    const rows = claim && /'report', ''/.test(data.query) ? [['2027-03-08']] : [];
    return Response.json({ command: '', rowCount: rows.length, rows, fields: [{ name: 'day', dataTypeID: 25 }] });
  };
  const res = { status(n) { out.status = n; return res; }, json(x) { out.body = x; return res; }, send(x) { out.body = x; return res; }, end() { return res; }, setHeader() {} };
  process.env.VERCEL_ENV = env;
  try { await handler({ query: {}, ...req }, res); } finally { globalThis.fetch = real; delete process.env.VERCEL_ENV; }
  return out;
}
const view = (body, more) => call(count, { method: 'POST', ...ask(PHONE), body }, more);

test('a page view stores numbers and a hash, never the connection, the browser or the address', async () => {
  const r = await view({ path: '/event/2027-03-10-secret-title', from: 'www.lesswrong.com' });
  assert.equal(r.status, 204);
  const stored = JSON.stringify(r.queries);
  assert.match(stored, /Event pages/);
  assert.match(stored, /lesswrong\.com/);
  assert.doesNotMatch(stored, /203\.0\.113|iPhone|secret-title/);
});

test('previews and tests count nothing, and a database that is down breaks nothing', async () => {
  assert.equal((await view({ path: '/' }, { env: 'preview' })).queries.length, 0);
  assert.equal((await view({ path: '/' }, { down: true })).status, 204);
  assert.equal((await view('nonsense')).status, 400);
});

test('bots are not visitors, and only a real host name counts as a source', () => {
  for (const agent of ['', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 HeadlessChrome/130', 'aisafetyevents.com live check']) assert.equal(pageView(ask(agent), { path: '/' }), null, agent);
  const from = (x) => pageView(ask(PHONE), { path: '/', from: x }).once.filter(([what]) => what === 'from').map(([, name]) => name);
  assert.deepEqual(from('www.lesswrong.com'), ['lesswrong.com']);
  for (const x of ['', 'aisafetyevents.com', '<b>x</b>.org', 'a'.repeat(90) + '.org', { a: 1 }]) assert.deepEqual(from(x), []);
  assert.deepEqual(pageView(ask(PHONE), { path: { x: 1 } }).always, [['page', 'Other addresses']]);
});

test('calendar apps are told apart; one event and a look in the browser are no subscription', () => {
  const app = (agent, query) => feedRead(ask(agent, { query }))?.once[0][1];
  assert.equal(app('Google-Calendar-Importer'), 'Google Calendar');
  assert.equal(app('iOS/19.0 (24A335) dataaccessd/1.0'), 'Apple Calendar');
  assert.equal(app('macOS/16.0 (25A354) CalendarAgent/1100'), 'Apple Calendar');
  assert.equal(app('Microsoft.Exchange/15.20'), 'Outlook');
  assert.equal(app('Mozilla/5.0 (X11; Linux) Gecko/20100101 Thunderbird/128.0'), 'Other apps');
  assert.equal(app(PHONE), undefined);
  assert.equal(app('iOS/19.0 dataaccessd/1.0', { event: 'x' }), undefined);
  // Google reads from many addresses, but it is one subscription.
  const google = (ip) => feedRead(ask('Google-Calendar-Importer', { headers: { 'x-forwarded-for': ip } })).who;
  assert.deepEqual(google('192.0.2.1'), google('192.0.2.2'));
});

test('a caller of the API is named after its site or its program', () => {
  const name = (agent, headers) => apiCall(ask(agent, { headers }))?.once[0][1];
  assert.equal(name(PHONE, { origin: 'https://www.lesswrong.com' }), 'lesswrong.com');
  assert.equal(name('node-fetch/3.0'), 'node-fetch');
  assert.equal(name(PHONE), 'a browser');
  assert.equal(name('<script>'), 'unnamed');
  assert.equal(name('aisafetyevents.com live check'), undefined);
});

test('the week is the last seven whole days, beside the seven before', () => {
  const row = (day, what, name, n) => ({ day, what, name, n });
  const s = summary([
    row('2027-03-01', 'visit', '', 4), row('2027-03-08', 'visit', '', 5), row('2027-03-14', 'visit', '', 6), row('2027-03-15', 'visit', '', 9),
    row('2027-03-08', 'feed', 'Google Calendar', 2), row('2027-03-09', 'feed', 'Google Calendar', 3),
    row('2027-03-09', 'from', 'lesswrong.com', 2),
  ], Date.parse('2027-03-15T12:00:00Z'));
  assert.deepEqual([s.visits, s.today, s.days.length], [{ now: 11, before: 4 }, 9, 7]);
  assert.deepEqual([s.days[0], s.days[6]], [['2027-03-08', 5], ['2027-03-14', 6]]);
  assert.deepEqual(s.feeds, [['Google Calendar', 3]]);
  assert.match(reportHtml(s), /lesswrong\.com/);
  assert.match(reportHtml(summary([])), /None yet/);
});

test('the numbers need the signed link', async () => {
  const get = (query) => call(usage, { method: 'GET', query });
  assert.equal((await get({ sig: 'x' })).status, 403);
  const r = await get({ sig: sign('usage', 'read') });
  assert.deepEqual([r.status, r.mails.length], [200, 0]);
  assert.match(r.body, /Use of aisafetyevents\.com/);
});

test('the weekly email goes out once, and is tried again when it fails', async () => {
  const get = (more) => call(usage, { method: 'GET' }, more);
  const sent = await get();
  assert.deepEqual([sent.status, sent.mails.length, sent.body], [204, 1, undefined]);
  assert.match(sent.mails[0].html, /\/api\/usage\?sig=[0-9a-f]{64}/);
  assert.equal((await get({ claim: false })).mails.length, 0);
  assert.equal((await get({ env: 'preview' })).mails.length, 0);
  const failed = await get({ mail: 500 });
  assert.equal(failed.status, 500);
  assert.match(failed.queries.at(-1).query, /^delete/);
});
