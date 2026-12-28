import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSource, flagged, healthTable, healthWarnings, outage } from '../lib/health.js';
import { report } from '../pipeline/report-health.mjs';
import { findIssue, mark } from '../pipeline/github.mjs';

const url = 'https://a.example';
const at = (today) => ({ today, now: `${today}T06:23:00.000Z` });
const run = (before, seen, today) => checkSource(before, { url, ...seen }, at(today));

test('a calendar that empties before its events took place has dropped, until those days are over', () => {
  const good = run(undefined, { upcoming: 5, last: '2027-02-01' }, '2026-12-23');
  assert.equal(good.state, 'ok');
  const gone = run(good, {}, '2026-12-24');
  assert.deepEqual([gone.state, gone.had], ['dropped', { upcoming: 5, last: '2027-02-01' }]);
  const still = run(gone, {}, '2026-12-25');
  assert.deepEqual([still.state, still.runs, still.since], ['dropped', 2, '2026-12-24']);
  assert.equal(run(still, {}, '2027-02-02').state, 'quiet');
  assert.equal(run(still, { upcoming: 1, last: '2027-01-02' }, '2026-12-26').state, 'ok');
});

test('a calendar whose last event has passed is quiet', () => {
  assert.equal(run({ state: 'ok', upcoming: 1, last: '2026-12-23', since: '2026-12-01', runs: 9 }, {}, '2026-12-24').state, 'quiet');
  assert.equal(run(undefined, {}, '2026-12-24').state, 'quiet');
});

test('an error does not hide that events were lost', () => {
  const good = run(undefined, { upcoming: 3, last: '2027-02-01' }, '2026-12-23');
  const broken = run(good, { error: 'HTTP 404' }, '2026-12-24');
  assert.deepEqual([broken.state, broken.had.upcoming], ['broken', 3]);
  assert.equal(run(broken, {}, '2026-12-25').state, 'dropped');
  assert.equal(run(undefined, { error: 'HTTP 404' }, '2026-12-24').state, 'broken');
});

const health = {
  Fine: run(undefined, { upcoming: 2, last: '2027-01-09' }, '2026-12-23'),
  Quiet: run(undefined, {}, '2026-12-23'),
  Gone: run(undefined, { error: 'HTTP 404' }, '2026-12-23'),
  Half: run(undefined, { upcoming: 2, last: '2027-01-09', problems: ['1 not judged: <b>x</b> | [y](z) @someone'] }, '2026-12-23'),
};

test('the report lists what to look at, and text from a source cannot format it', () => {
  assert.deepEqual(flagged(health).map(([n]) => n), ['Gone', 'Half']);
  const table = healthTable(health);
  assert.match(table, /1 with events, 1 quiet, 2 to look at/);
  assert.ok(!table.includes('<b>') && !table.includes('[y](z)') && !table.includes('@someone'));
  assert.deepEqual(healthWarnings({ 'A: b': { ...health.Gone, error: 'HTTP 404\n::error::x' } }), ['::warning title=A%3A b%3A broken::HTTP 404 ::error::x']);
});

test('one issue is kept up to date, and a comment is added only on the second bad run', async () => {
  const log = [];
  const github = (issue) => ({ findIssue: async () => issue, saveIssue: async (i, x) => { log.push(['save', i?.number, x.title]); return { number: 7 }; }, comment: async (i, body) => log.push(['comment', body]), closeIssue: async (i) => log.push(['close', i.number]) });
  await report({ at: '2026-12-23T06:23:00Z', sources: health }, github(null));
  assert.deepEqual(log.splice(0), [['save', undefined, 'Source health']]);
  await report({ at: '2026-12-23T12:23:00Z', sources: { Gone: { ...health.Gone, runs: 2 } } }, github({ number: 7 }));
  assert.deepEqual(log.splice(0), [['save', 7, 'Source health'], ['comment', '- **Gone** is broken: HTTP 404']]);
  await report({ at: '2026-12-23T18:23:00Z', sources: { Fine: health.Fine } }, github({ number: 7 }));
  assert.deepEqual(log, [['close', 7]]);
  const list = [{ number: 1, body: 'x' }, { number: 2, body: mark('source-health') + '\nx' }];
  assert.equal((await findIssue('source-health', async (path) => { assert.match(path, /creator=github-actions/); return list; })).number, 2);
});

test('a run fails when a quarter of the sources could not be read, and not for one broken page', () => {
  const failed = (n) => Array.from({ length: n }, () => ({ name: 's', reason: 'out of credit' }));
  assert.equal(outage(failed(1), 247), '');
  assert.equal(outage([...failed(125), { name: 'x', reason: 'HTTP 403' }], 247), '126 of 247 sources could not be read. 125 times: out of credit');
});
