import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localTimes, momentOf, parseIcsTime, validZone, zoneLabel } from '../lib/time.js';

const at = (s) => Date.parse(s);

test('an evening in the Americas stays on its own date', () => {
  assert.deepEqual(localTimes(at('2026-12-21T01:30Z'), at('2026-12-21T08:00Z'), 'America/Los_Angeles'), { start: '2026-12-20', end: '2026-12-20', time: '17:30–00:00 PT' });
  assert.deepEqual(localTimes(at('2027-01-07T00:00Z'), at('2027-01-07T02:00Z'), 'America/Los_Angeles'), { start: '2027-01-06', end: '2027-01-06', time: '16:00–18:00 PT' });
  assert.deepEqual(localTimes(at('2027-01-06T23:30Z'), NaN, 'America/Sao_Paulo'), { start: '2027-01-06', end: '2027-01-06', time: '20:30 Sao Paulo time' });
});

test('a morning in Asia or Australia is already the next date', () => {
  assert.deepEqual(localTimes(at('2027-01-06T23:00Z'), at('2027-01-07T01:00Z'), 'Australia/Sydney'), { start: '2027-01-07', end: '2027-01-07', time: '10:00–12:00 Sydney time' });
});

test('events of several days keep their last day and show only the start time', () => {
  assert.deepEqual(localTimes(at('2027-01-29T09:00Z'), at('2027-01-31T17:00Z'), 'Europe/Lisbon'), { start: '2027-01-29', end: '2027-01-31', time: '09:00 Lisbon time' });
});

test('Vancouver no longer changes its clocks (this fails if the time zone data of Node is out of date)', () => {
  assert.equal(localTimes(at('2027-01-08T00:30Z'), at('2027-01-08T02:30Z'), 'America/Vancouver').time, '17:30–19:30 Vancouver time');
  assert.equal(localTimes(at('2027-07-08T00:30Z'), NaN, 'America/Vancouver').time, '17:30 PT');
});

test('zone names follow the season', () => {
  assert.equal(zoneLabel('Europe/Berlin', at('2027-01-10')), 'CET');
  assert.equal(zoneLabel('Europe/Berlin', at('2027-07-10')), 'CEST');
  assert.equal(zoneLabel('Europe/London', at('2027-07-10')), 'UK time');
});

test('feed times: UTC, a named zone, all day, no zone, and nonsense', () => {
  assert.deepEqual(parseIcsTime('20270112T180000Z'), { ms: at('2027-01-12T18:00Z'), tz: '' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=Europe/Berlin'), { ms: at('2027-01-12T18:00Z'), tz: 'Europe/Berlin' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=UTC'), { ms: at('2027-01-12T19:00Z'), tz: '' });
  assert.deepEqual(parseIcsTime('20270112', ';VALUE=DATE'), { day: '2027-01-12' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=Romance Standard Time'), { day: '2027-01-12', clock: '19:00' });
  assert.equal(parseIcsTime('soon'), null);
});

test('the day the clocks change', () => {
  assert.equal(momentOf('2027-03-14', '09:00', 'America/New_York'), at('2027-03-14T13:00Z'));
  assert.equal(momentOf('2027-03-13', '09:00', 'America/New_York'), at('2027-03-13T14:00Z'));
});

test('only real zones are accepted', () => {
  assert.equal(validZone('America/New_York'), 'America/New_York');
  for (const tz of ['', null, 'PT', 'Mars/Base', 'America']) assert.equal(validZone(tz), '');
});
