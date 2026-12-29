// The place of a posted event: it has to be one that the location list can find.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import submit from '../api/submit.js';
import { pointsOf, postedPlace, searchPlaces, unplaced } from '../lib/geo.js';

const place = (city, country) => { const p = postedPlace(city, country); return p && `${p.city}|${p.country}`; };

test('a posted place is written as the site writes it, or turned down', () => {
  assert.equal(place('Pittsburgh, PA', 'USA'), 'Pittsburgh|USA');
  assert.equal(place('Portland, ME', 'USA'), 'Portland, ME|USA', 'the name alone is the one in Oregon');
  assert.equal(place('Washington, DC', 'USA'), 'Washington, DC|USA');
  assert.equal(place('New York, NY', 'United States'), 'New York|USA');
  assert.equal(place('München', 'Deutschland'), 'Munich|Germany');
  for (const [city, country] of [['Pittsburg', 'USA'], ['Oakland, PA and Berkeley', 'USA'], ['Paris', 'Germany'], ['', 'USA'], ['Berlin', ''], ['Pittsburgh', 'Atlantis']]) {
    assert.equal(place(city, country), city === 'Pittsburg' ? 'Pittsburg|USA' : null, `${city}, ${country}`);
  }
});

test('every city that the form offers can be posted, and is found where it is', () => {
  for (const q of ['san', 'port', 'spring', 'lon', 'new', 'wash', 'ber', 'saint', 'paris', 'cam', 'oak', 'mil']) for (const c of searchPlaces(q).cities) {
    const at = c.name.split(', ');
    const country = at.pop();
    const p = postedPlace(at.join(', '), country);
    assert.ok(p, c.name);
    assert.deepEqual(pointsOf(p), [[c.lat, c.lon]], `${c.name} became ${p.city}`);
  }
});

test('the form turns down a place that the site cannot find, before anything is stored', async () => {
  const post = async (body) => {
    const out = {};
    const res = { status(n) { out.status = n; return this; }, json(x) { Object.assign(out, x); } };
    await submit({ method: 'POST', headers: {}, body: { title: 'Meetup', start: '2099-01-22', url: 'https://example.org/a', ...body } }, res);
    return [out.status, out.error];
  };
  assert.deepEqual(await post({ city: 'Oakland Library', country: 'USA' }), [400, 'Choose the nearest city from the list.']);
  assert.deepEqual(await post({}), [400, 'Choose the nearest city, or say that people can join online.']);
});

test('an event in a town that no list knows is reported', () => {
  assert.deepEqual(unplaced([{ city: 'Berlin', country: 'Germany' }, { city: 'Nowhere, WY', country: 'USA' }, { city: 'Worldwide', country: '' }]).map((e) => e.city), ['Nowhere, WY']);
});
