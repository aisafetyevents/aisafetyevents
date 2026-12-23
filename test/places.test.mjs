import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placed, placeKey } from '../lib/places.js';
import { listedEvents } from '../lib/listed.js';
import { eventPasses, parseFilters } from '../lib/calendar.js';

const event = (title, city, country, online, type = 'Meetup') => ({ id: title, title, start: '2027-01-12', end: '2027-01-12', city, country, online, type, url: 'https://a.example/' + encodeURIComponent(title), organizer: 'X', status: 'published' });

test('an online event does not take the place of the group that runs it', () => {
  for (const e of [event('PauseAI Sverige - Medlemsmöte', '', 'Sweden', true), event('Tuesday Call Squad', 'Washington', 'USA', true, 'Action'), event('UK online meetup', 'London', 'UK', true)]) {
    const { city, country } = placed(e);
    assert.deepEqual([city, country], ['', ''], e.title);
    assert.equal(eventPasses(placed(e), { place: '', incOnline: false }), false, e.title);
  }
});

test('hybrid and in-person events keep their place', () => {
  assert.equal(placed(event('Winter School', 'Berkeley', 'USA', true, 'Course')).city, 'Berkeley');
  assert.equal(placed(event('AI Safety Forum', 'Sydney', 'Australia', true, 'Conference')).city, 'Sydney');
  assert.equal(placed(event('Virtual agents conference', 'Paris', 'France', true, 'Conference')).city, 'Paris');
  assert.equal(placed(event('Call-in day', 'Leeds', 'UK', false, 'Action')).city, 'Leeds');
  assert.equal(placed(event('January meetup', '', 'Canada', false)).country, 'Canada');
});

test('one city has one name, also in old links and subscriptions', () => {
  const events = listedEvents([event('Rally', 'New York City', 'USA', false), event('ControlAI NYC', 'New York', 'United States', false), event('Rencontre', 'Montréal', 'Canada', false), event('Party', 'Berlin', 'Germany', false)]);
  assert.deepEqual([...new Set(events.map((e) => e.city))].sort(), ['Berlin', 'Montreal', 'New York']);
  for (const place of ['p:USA|New York City', 'p:USA|New York', 'p:United States|NYC']) {
    const filters = parseFilters({ place }, events);
    assert.deepEqual(events.filter((e) => eventPasses(e, filters)).map((e) => e.title).sort(), ['ControlAI NYC', 'Rally'], place);
  }
  assert.equal(placeKey('@online'), '@online');
  assert.equal(placeKey('p:UK|Washington'), 'p:UK|Washington');
  assert.equal(placeKey(''), '');
});
