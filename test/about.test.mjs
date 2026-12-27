import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, pageText, plain, usable } from '../pipeline/about.mjs';
import { extract, icsFeed } from '../pipeline/extract.mjs';

const LONG = 'We read a recent paper on AI control together and discuss what it means for evaluations. Newcomers are welcome. Bring 2 questions.';
const GOOD = 'A group reads and discusses a recent paper on AI control. Newcomers are welcome.';
const row = (id, more) => ({ id, title: 'Reading Group', organizer: 'AIS', type: 'Meetup', url: `https://luma.com/${id}`, ...more });
const run = async (rows, texts, ask, more = {}) => {
  const saved = {};
  const count = await describe(rows, new Map(texts), { ask, load: async () => { throw new Error('HTTP 429'); }, save: (r, about, type) => { saved[r.id] = type ? [about, type] : about; }, ...more });
  return { saved, count };
};
const says = (about, type = 'Meetup') => async (_, user) => ({ events: [...user.matchAll(/^EVENT (\d+)$/gm)].map((m) => ({ n: Number(m[1]), about, type })) });

test('a description may not say when, where to click, or what it costs, and makes up no numbers', () => {
  assert.equal(usable(GOOD, LONG), GOOD);
  for (const bad of ['Join us on 12 January for a talk about alignment.', 'A talk about alignment on January 12 with experts.', 'A talk about alignment at 7pm, open to all.', 'Read more at www.example.org about alignment.',
    'A meeting every Tuesday about AI policy work.', 'A talk about alignment, entry is $5 for all.', 'Discuss 3 papers on AI control in a group.', 'A weekly call of the group; no agenda is given.', 'The text on the page is mostly website navigation.', '<b>A talk</b> about alignment for everybody', 'Short.', null, 7]) assert.equal(usable(bad, LONG), '', String(bad));
  assert.equal(usable('Bring 2 questions and discuss a paper on control.', LONG), 'Bring 2 questions and discuss a paper on control.');
  assert.equal(usable(`${GOOD} ${'And so on and on. '.repeat(30)}`, LONG).length <= 320, true);
});

test('the dates of a series are asked about once, and all get the text', async () => {
  let calls = 0;
  const rows = [row('a'), row('b'), row('c', { title: 'Other Group' })];
  const { saved, count } = await run(rows, [[rows[0], LONG], [rows[1], LONG], [rows[2], LONG]], (s, u) => { calls++; return says(GOOD)(s, u); });
  assert.deepEqual(saved, { a: GOOD, b: GOOD, c: GOOD });
  assert.equal(calls, 1);
  assert.deepEqual(count, { written: 3, none: 0, later: 0 });
});

test('without a text in the feed the page of the event is read, and one out of reach waits for the next run', async () => {
  const page = `<meta property="og:description" content="${LONG}"><p>Sign in</p>`;
  assert.deepEqual((await run([row('a')], [], says(GOOD), { load: async () => page })).saved, { a: GOOD });
  assert.deepEqual((await run([row('a')], [], says(GOOD))), { saved: {}, count: { written: 0, none: 0, later: 1 } });
  assert.deepEqual((await run([row('a')], [], says(GOOD), { load: async () => { throw new Error('HTTP 404'); } })).saved, { a: '' });
  assert.deepEqual((await run([row('a'), row('b', { title: 'X' })], [], says(GOOD), { load: async () => page, pages: 1 })).count, { written: 1, none: 0, later: 1 });
});

test('a site that says it is asked too much is left alone until the next run', async () => {
  let asked = 0;
  const rows = [...'abcdefgh'].map((id) => row(id, { title: id, url: `https://${id > 'd' ? 'lu.ma' : 'luma.com'}/${id}` }));
  const { count } = await run(rows, [], says(GOOD), { load: async () => { asked++; throw new Error('HTTP 429'); } });
  assert.equal(count.later, 8);
  assert.ok(asked <= 5, `${asked} requests`); // three, and what was already on its way
});

test('dates with a topic of their own get a text of their own', async () => {
  const rows = [row('a'), row('b')];
  const topic = async (_, u) => ({ events: u.split(/^EVENT /m).slice(1).map((x) => ({ n: Number(x[0]), about: `${GOOD} Topic: ${/paper on (\w+)/.exec(x)[1]}.` })) });
  const { saved } = await run(rows, [[rows[0], LONG], [rows[1], LONG.replace('AI control', 'evals')]], topic);
  assert.match(saved.a, /Topic: AI/);
  assert.match(saved.b, /Topic: evals/);
});

test('a feed with nothing but an address leads to the page, and the full text can correct the type', async () => {
  const r = row('a');
  const address = '380 Military Rd, exact spot will be shared a few days before the event. Cremorne, NSW, Australia';
  const ask = async (s, u) => says(u.includes('Military') ? '' : GOOD, 'Workshop')(s, u);
  assert.deepEqual((await run([r], [[r, address]], ask, { load: async () => `<p>${LONG}</p>` })).saved, { a: [GOOD, 'Workshop'] });
  assert.deepEqual((await run([r], [[r, LONG]], says(GOOD, 'Party'))).saved, { a: GOOD });
});

test('a bad answer is asked for once more, a failing model costs nothing but this run', async () => {
  let calls = 0;
  const r = row('a');
  const once = async (s, u) => says(calls++ ? GOOD : 'Join us on 12 January for this.')(s, u);
  assert.deepEqual((await run([r], [[r, LONG]], once)).saved, { a: GOOD });
  assert.deepEqual((await run([r], [[r, LONG]], says(''))).saved, { a: '' });
  assert.deepEqual((await run([r], [[r, LONG]], async () => { throw new Error('HTTP 529'); })), { saved: {}, count: { written: 0, none: 0, later: 1 } });
});

test('the event data of a page comes before its other text', () => {
  const data = `<script type="application/ld+json">{"@type":"Event","name":"X","startDate":"2027-01-12","description":"${LONG}"}</script><p>Cookies</p>`;
  assert.equal(pageText(data), LONG);
  assert.equal(plain('Get up-to-date information at: https://luma.com/x  Hello &amp; <b>welcome</b>'), 'Hello & welcome');
});

test('the text of a feed stays with its event', async () => {
  const content = icsFeed(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Reading\nDTSTART:20270112T180000Z\nURL:https://a.b/c\nDESCRIPTION:${LONG}\nEND:VEVENT\nEND:VCALENDAR`, { today: '2027-01-01' });
  const [r] = await extract({ name: 's', url: 'https://a.b' }, content, '2027-01-01', async () => ({ events: [{ ref: 1, title: 'Reading' }] }));
  assert.equal(r.text, LONG);
});
