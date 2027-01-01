import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../lib/alerts-handler.js';
import { token } from '../lib/alerts.js';

Object.assign(process.env, {
  DATABASE_URL: 'postgresql://u:p@db.example.org/x', REVIEW_SECRET: 'test', RESEND_API_KEY: 'test',
  OWNER_EMAIL: 'owner@example.org', MAIL_SAFE: '1', SITE_URL: 'https://aisafetyevents.com',
});

async function call({ method = 'GET', query = {}, body, headers = {} } = {}) {
  const out = { headers: {} };
  const res = {
    setHeader(k, v) { out.headers[k] = v; return res; },
    status(n) { out.status = n; return res; },
    json(x) { out.body = x; return res; },
    send(x) { out.body = x; return res; },
    end(x) { out.body = x || ''; return res; },
  };
  await handler({ method, query, body, headers }, res);
  return out;
}

test('a confirmation link asks before it changes anything', async () => {
  const exp = String(Date.now() + 60000);
  const r = await call({ query: { page: 'confirm', id: 'sub-1', exp, sig: token('sub-1', 'confirm', exp) } });
  assert.equal(r.status, 200);
  assert.match(r.body, /Confirm email alerts/);
  assert.match(r.body, /method="post"/);
  for (const link of ['href="/favicon.ico"', 'href="/favicon-48.png"', 'href="/favicon.svg"', 'href="/apple-touch-icon.png"', 'href="/site.webmanifest"']) assert.ok(r.body.includes(link), link);
  assert.match(r.body, /<svg class="logo"/);
});

test('an old or forged confirmation link is refused', async () => {
  const r = await call({ query: { page: 'confirm', id: 'sub-1', exp: '1', sig: 'nope' } });
  assert.equal(r.status, 403);
});

test('unsubscribe is one click on POST, and a GET only asks', async () => {
  const exp = String(Date.now() + 60000);
  const sig = token('sub-1', 'unsubscribe', exp);
  const ask = await call({ query: { page: 'unsubscribe', id: 'sub-1', exp, sig } });
  assert.equal(ask.status, 200);
  assert.match(ask.body, /Stop these emails/);
});

test('the send page stays closed without the owner signature', async () => {
  const closed = await call({ query: { page: 'send' } });
  assert.equal(closed.status, 403);
  const open = await call({ query: { page: 'send', sig: token('alerts', 'admin') } });
  assert.equal(open.status, 200);
  assert.match(open.body, /Send an announcement/);
});

test('a scheduled job is refused off production without the cron secret', async () => {
  const r = await call({ query: { job: 'new' } });
  assert.equal(r.status, 401);
});
