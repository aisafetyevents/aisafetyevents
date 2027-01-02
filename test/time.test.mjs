import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// public/time.js is a plain browser script, so it is loaded as text.
const localize = new Function(`${readFileSync(new URL('../public/time.js', import.meta.url), 'utf8')};return localize`)();

function seen(visitor, time, event = {}) {
  const before = process.env.TZ;
  process.env.TZ = visitor;
  try {
    const e = localize({ start: '2027-01-20', end: '2027-01-20', city: '', country: '', online: true, ...event, time });
    return [e.start, e.clock, e.time];
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test("online events move to the visitor's time and date", () => {
  assert.deepEqual(seen('Europe/London', '19:00–20:30 PT'), ['2027-01-21', '03:00', '03:00–04:30 your time (20 Jan, 19:00–20:30 PT)']);
  assert.deepEqual(seen('America/Los_Angeles', '17:30 Canberra time'), ['2027-01-19', '22:30', '22:30 your time (20 Jan, 17:30 Canberra time)']);
  assert.deepEqual(seen('America/New_York', '10:30 US Central'), ['2027-01-20', '11:30', '11:30 your time (10:30 US Central)']);
  assert.deepEqual(seen('Europe/London', '19:00 UK time'), ['2027-01-20', '19:00', '19:00 UK time']);
  assert.equal(seen('Europe/London', '9:00 New York time')[1], '14:00');
  assert.equal(seen('Europe/London', '16:00 PT', { country: 'Canada' })[1], '00:00', 'a country alone is not a place to go');
});

test('offsets and daylight saving count', () => {
  assert.equal(seen('Europe/London', '19:00 GMT+1')[1], '18:00');
  for (const time of ['19:00 UTC-5', '19:00 UTC−5', '19:00 UTC -5']) assert.equal(seen('Europe/London', time)[1], '00:00', time);
  assert.equal(seen('Europe/London', '19:00 PT', { start: '2027-03-20', end: '2027-03-20' })[1], '02:00');
  assert.equal(seen('America/New_York', '19:00 UK time', { start: '2027-03-28', end: '2027-03-28' })[1], '14:00');
  assert.match(seen('Asia/Tokyo', '23:00–04:00 UK time', { start: '2027-03-27', end: '2027-03-27' })[2], /^08:00–12:00 /);
});

test('each kind of date formatter is made once, because making one is slow on a phone', () => {
  const Made = Intl.DateTimeFormat;
  let made = 0;
  Intl.DateTimeFormat = new Proxy(Made, { construct: (...a) => { made++; return Reflect.construct(...a); } });
  try {
    for (let day = 10; day < 30; day++) {
      const e = localize({ start: `2027-01-${day}`, end: `2027-01-${day}`, city: '', country: '', online: true, time: '19:00–20:30 Madrid time' }, 'Asia/Tokyo');
      assert.deepEqual([e.start, e.clock], [`2027-01-${day + 1}`, '03:00']);
    }
  } finally { Intl.DateTimeFormat = Made; }
  assert.ok(made > 0 && made < 10, `${made} formatters for 20 events`);
});

test("events with a place keep that place's time", () => {
  assert.deepEqual(seen('Asia/Tokyo', '18:30–20:30 PT', { online: false, city: 'Oakland' }), ['2027-01-20', '18:30', '18:30–20:30 PT']);
  assert.deepEqual(seen('Asia/Tokyo', '8:00', { city: 'Berlin', country: 'Germany' }), ['2027-01-20', '08:00', '8:00 local time']);
});

test('unclear times stay as they were given', () => {
  assert.deepEqual(seen('Asia/Tokyo', '19:00'), ['2027-01-20', '', '19:00 (time zone not given)']);
  for (const time of ['', '19:00 IST', '19:00 CST', '19:00 MST', '19:00 UTC+5:30', '19:00 GMT+5.5', '19:00 GMT+5½', '19:00 GMT (+1)', '19:00 GMT/BST', '19:00 (PT)', '19:00, PT', '7:00 PM ET', '7:00–8:00pm ET', 'Evening'])
    assert.deepEqual(seen('Asia/Tokyo', time), ['2027-01-20', '', time]);
  assert.equal(seen('Asia/Tokyo', '19:00', { online: false })[1], '', 'no place yet');
});

test('an event that runs past midnight is not an event of two days', () => {
  const night = localize({ start: '2027-01-19', end: '2027-01-20', city: 'Berlin', country: '', online: false, time: '23:00–01:00' });
  assert.equal(night.end, '2027-01-19');
});

test('a time that stays as it is at the place names its zone', () => {
  const at = (time, more) => { const e = localize({ start: '2027-01-20', end: '2027-01-20', city: 'Berlin', country: 'Germany', online: false, time, ...more }); return [e.clock, e.zone, e.time]; };
  assert.deepEqual(at('19:00 CET'), ['19:00', 'CET', '19:00 CET']);
  assert.deepEqual(at('18:00–20:00 Vancouver time, Main Library'), ['18:00', 'Vancouver time', '18:00–20:00 Vancouver time, Main Library']);
  assert.deepEqual(at('18:00 JST'), ['18:00', 'JST', '18:00 JST']);
  assert.deepEqual(at('10:00–18:00'), ['10:00', 'local time', '10:00–18:00 local time']);
  assert.deepEqual(at("19:30, Smith's Alternative"), ['19:30', 'local time', "19:30 local time, Smith's Alternative"]);
  assert.deepEqual(at('18:00 local time, at home'), ['18:00', 'local time', '18:00 local time, at home']);
  assert.deepEqual(at('19:00 TBA'), ['19:00', 'local time', '19:00 TBA']);
  assert.deepEqual(at('Evening'), ['', '', 'Evening']);
});

test('a named time zone replaces the one of the device, also for the date', () => {
  const call = (tz, name) => localize({ start: '2027-01-11', end: '2027-01-11', city: '', country: '', online: true, time: '17:00–17:30 PT' }, tz, name);
  const tokyo = call('Asia/Tokyo', 'Japan Time');
  assert.deepEqual([tokyo.start, tokyo.clock, tokyo.time], ['2027-01-12', '10:00', '10:00–10:30 Japan Time (11 Jan, 17:00–17:30 PT)']);
  const here = call('America/Los_Angeles', 'Pacific Time');
  assert.deepEqual([here.start, here.time], ['2027-01-11', '17:00–17:30 PT']);
  const oakland = localize({ start: '2027-01-09', end: '2027-01-09', city: 'Oakland', country: 'USA', online: false, time: '15:00 PT' }, 'Asia/Tokyo', 'Japan Time');
  assert.deepEqual([oakland.start, oakland.time], ['2027-01-09', '15:00 PT'], 'an event in a city keeps the time there');
});

test('clock times follow the visitor, with one dash and AM or PM once', () => {
  const clockStyle = new Function(`${readFileSync(new URL('../public/time.js', import.meta.url), 'utf8')};return clockStyle`)();
  const us = (t) => clockStyle(t, 'en-US').replace(/\s/g, ' ');
  assert.equal(us('18:30-20:00 CET'), '6:30–8:00 PM CET');
  assert.equal(us('11:00–13:00 ET, Room 4'), '11:00 AM–1:00 PM ET, Room 4');
  assert.equal(us('19:00 PT'), '7:00 PM PT');
  assert.equal(us('7:00 pm - 9:00 pm'), '7:00–9:00 pm');
  assert.equal(clockStyle('18:30 - 20:00 CET', 'en-GB'), '18:30–20:00 CET');
});
