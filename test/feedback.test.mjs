import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/feedback.js';
import { countFeedback } from '../lib/db.js';
import { feedbackMail } from '../lib/mail.js';

Object.assign(process.env, {
  DATABASE_URL: 'postgresql://u:p@db.example.org/x', REVIEW_SECRET: 'test', RESEND_API_KEY: 'test', OWNER_EMAIL: 'owner@example.org',
});

// Stands in for the database and Resend, both of which are reached with fetch.
async function post(body, { allowed = true, mail = 200 } = {}) {
  const mails = [];
  const queries = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const data = JSON.parse(init.body);
    if (String(url).includes('api.resend.com')) {
      mails.push(data);
      return new Response('{}', { status: mail });
    }
    queries.push(data);
    const rows = allowed && /^insert/.test(data.query) ? [['2027-03-10']] : [];
    return Response.json({ command: '', rowCount: rows.length, rows, fields: [{ name: 'at', dataTypeID: 25 }] });
  };
  const out = { mails, queries };
  const res = { status(n) { out.status = n; return res; }, json(x) { out.body = x; return res; } };
  try { await handler({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9' }, body }, res); } finally { globalThis.fetch = real; }
  return out;
}

test('a message is emailed to the owner, and a reply goes to the visitor', async () => {
  const r = await post({ message: ' Events in Lagos are missing. ', email: 'visitor@example.org' });
  assert.equal(r.status, 200);
  assert.equal(r.mails.length, 1);
  assert.deepEqual(r.mails[0].to, ['owner@example.org']);
  assert.equal(r.mails[0].reply_to, 'visitor@example.org');
  assert.equal(r.mails[0].subject, 'Site feedback: Events in Lagos are missing.');
});

test('the message, the address and the connection are not stored', async () => {
  const { queries } = await post({ message: 'Secret words', email: 'visitor@example.org' });
  assert.ok(queries.length);
  assert.doesNotMatch(JSON.stringify(queries), /Secret words|visitor@|203\.0\.113/);
});

test('the address is optional, but must be one plain address', async () => {
  const none = await post({ message: 'Hi' });
  assert.equal(none.status, 200);
  assert.equal('reply_to' in none.mails[0], false);
  for (const email of ['nope', 'a@b.org, c@d.org', 'a@b.org\nBcc: c@d.org', 'X <a@b.org>']) {
    const r = await post({ message: 'Hi', email });
    assert.deepEqual([r.status, r.mails.length], [400, 0], email);
  }
});

test('empty, too long and odd messages are refused, and bots get no email', async () => {
  for (const body of [{}, { message: '  ' }, { message: { a: 1 } }, { message: 'x'.repeat(4001) }, 'not json', null]) {
    const r = await post(body);
    assert.deepEqual([r.status, r.mails.length], [400, 0]);
  }
  assert.equal((await post({ message: 'Hi', website: 'spam' })).mails.length, 0);
});

test('over the limit nothing is emailed, and a failed email is not called sent', async () => {
  const over = await post({ message: 'Hi' }, { allowed: false });
  assert.deepEqual([over.status, over.mails.length], [429, 0]);
  assert.equal((await post({ message: 'Hi' }, { mail: 500 })).status, 500);
});

test('the message is text in the email, never HTML, and the subject is one short line', () => {
  const m = feedbackMail('<img src=x onerror=alert(1)>\n' + 'long '.repeat(40), '');
  assert.ok(m.html.includes('&lt;img src=x'));
  assert.ok(!m.html.includes('<img'));
  assert.ok(!m.subject.includes('\n') && m.subject.length < 80);
});

test('the first message makes the table, and any other database error stops it', async () => {
  let made = false;
  const q = async ([text]) => {
    if (/^create/.test(text)) { made = true; return []; }
    if (!made) throw Object.assign(new Error('missing'), { code: '42P01' });
    return /^insert/.test(text) ? [{}] : [];
  };
  assert.equal(await countFeedback('h', q), true);
  await assert.rejects(countFeedback('h', async () => { throw Object.assign(new Error('down'), { code: '08006' }); }));
});
