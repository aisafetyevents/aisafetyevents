import test from 'node:test';
import assert from 'node:assert/strict';
import { addressChange, cleanAddress, fullAddress, mapLink } from '../lib/address.js';
import { buildEvent, googleLink } from '../lib/calendar.js';
import { listedEvents } from '../lib/listed.js';
import { answer, eventData } from '../lib/pages.js';
import { normalize } from '../lib/normalize.js';
import { icsFeed } from '../pipeline/extract.mjs';
import { pageAddress } from '../pipeline/adapters.mjs';
import { readFeed } from '../pipeline/plain.mjs';

test('an address is kept as the organizer writes it, and what says no more than the city is none', () => {
  for (const [given, country, want = given] of [
    ['Mox, 1680 Mission St, San Francisco, CA 94103, USA', 'USA'], ['CARL S03', 'Germany'], ['CIC, 12th floor, Cambridge', 'USA'], ['San Francisco, 1455 3rd St', 'USA'],
    ['Canberra, Australia', 'Australia', ''], ['Washington, D.C., District of Columbia, United States', 'USA', ''], ['10115 Berlin, Germany', 'Germany', ''], ['Brooklyn, New York', 'USA', ''],
    ['300, Royal Victoria Place, Royal Tunbridge Wells, Tunbridge Wells TN1 2SS, UK', 'UK'], ['University | Humanisten, Renströmsgatan 6, 412 55 Göteborg, Sweden', 'Sweden', 'University, Humanisten, Renströmsgatan 6, 412 55 Göteborg, Sweden'],
    ['TBD', 'Germany', ''], ['Register to See Address', 'Germany', ''], ['https://luma.com/abc', 'Germany', ''], ['Zoom', '', ''],
    ['<#1458611627069804729>', 'USA', ''], ['Src channels, opt in', 'USA', ''], ['Moot Hall; Old College', 'UK', ''], [`${'x'.repeat(201)}`, 'UK', ''], [undefined, 'UK', ''], [{ a: 1 }, 'UK', ''],
    ['Room 5, https://meet.example.org/x', 'USA', 'Room 5'], ['Old Hall, call +44 7700 900123 or a@b.co', 'UK', 'Old Hall, call or'],
  ]) assert.equal(cleanAddress(given, country), want, String(given));
});

test('an address can stand alone, and a map finds it', () => {
  const full = (address, city, country) => fullAddress({ address, city, country });
  assert.equal(full('CARL S03', 'Aachen', 'Germany'), 'CARL S03, Aachen, Germany');
  assert.equal(full('Café X, Montréal', 'Montreal', 'Canada'), 'Café X, Montréal');
  assert.equal(full('300 Ashland Pl, Brooklyn, NY 11217, USA', 'New York', 'USA'), '300 Ashland Pl, Brooklyn, NY 11217, USA');
  assert.equal(full('', 'Aachen', 'Germany'), '');
  assert.equal(mapLink('A & B, Köln'), 'https://www.google.com/maps/search/?api=1&query=A+%26+B%2C+K%C3%B6ln');
});

test('a feed gives the address, except when only guests see it or the event is online', () => {
  const feed = (location) => icsFeed(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:evt-1@events.lu.ma\r\nSUMMARY:AI Safety Evening\r\nDTSTART:20270312T170000Z\r\nDTEND:20270312T190000Z\r\nDESCRIPTION:https://luma.com/abc\r\nLOCATION:${location}\r\nEND:VEVENT\r\nEND:VCALENDAR`, { today: '2027-03-01' });
  const read = (location) => {
    const [r] = readFeed({ name: 'AI Safety Berlin', city: 'Berlin', country: 'Germany', all: true }, feed(location).refs, { today: '2027-03-01' });
    return normalize({ ...r, address: r.address || r.location });
  };
  assert.equal(read('Betahaus\\, Rudi-Dutschke-Str. 23\\, 10969 Berlin\\, Germany').address, 'Betahaus, Rudi-Dutschke-Str. 23, 10969 Berlin, Germany');
  assert.deepEqual([read('https://luma.com/event/evt-1').city, read('https://luma.com/event/evt-1').address], ['Berlin', '']);
  assert.equal(read('Zoom').address, '');
});

test('the page of an event gives its address, and only that of this event', () => {
  const page = (x) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'Evening', startDate: '2027-03-12T18:30:00-05:00', url: 'https://www.meetup.com/a-group/events/123/', ...x })}</script>`;
  const row = { url: 'https://www.meetup.com/a-group/events/123/', start: '2027-03-12', country: 'USA' };
  const bar = { '@type': 'Place', name: 'The Bar', address: { '@type': 'PostalAddress', streetAddress: '1 Main Street', addressLocality: 'New York', addressRegion: 'NY', addressCountry: 'us' } };
  assert.equal(pageAddress(page({ location: bar }), row), 'The Bar, 1 Main Street, New York, NY, USA');
  assert.equal(pageAddress(page({ location: { '@type': 'Place', name: 'Register to See Address', address: { addressLocality: 'New York' } } }), row), '');
  assert.equal(pageAddress(page({ location: bar, url: 'https://www.meetup.com/a-group/events/124/' }), row), null);
  assert.equal(pageAddress(page({ location: bar, startDate: '2027-04-12' }), row), null);
  assert.equal(pageAddress('<p>Not found</p>', row), null);
});

test('a posted address is optional, and an online event has none', () => {
  const post = (x) => normalize({ title: 'Evening', start: '2027-03-12', url: 'https://example.org', city: 'Berlin', country: 'Germany', ...x }, { via: 'post' }).address;
  assert.equal(post({}), '');
  assert.equal(post({ address: ' Moos,  Moosdorfstr. 7 ' }), 'Moos, Moosdorfstr. 7');
  assert.equal(post({ address: 'Moos', online: true }), 'Moos');
  assert.equal(post({ address: 'Moos', online: true, city: '', country: '' }), '');
});

test('a row follows its own calendar, and nothing else changes its address', () => {
  const row = { id: 'a', via: 'auto', source: 'Berlin', city: 'Berlin', country: 'Germany', online: false, address: 'Old Hall' };
  const e = { source: 'Berlin', address: 'New Hall' };
  const feed = { utcDay: '2027-03-12' };
  const own = { own: true };
  assert.equal(addressChange(row, e, feed, own), 'New Hall');
  assert.equal(addressChange(row, { ...e, address: '' }, feed, own), '', 'hidden by the organizer');
  assert.equal(addressChange(row, { ...e, address: 'Old Hall' }, feed, own), null);
  assert.equal(addressChange(row, { ...e, address: '' }, {}, own), null, 'a page that names no address');
  assert.equal(addressChange(row, { ...e, source: 'Other' }, feed, own), null);
  assert.equal(addressChange(row, e, { ...feed, byHand: true }, own), null);
  assert.equal(addressChange(row, e, feed, { own: true, copy: true }), null);
  assert.equal(addressChange(row, e, { ...feed, unsure: 'online, or at that address?' }, own), null);
  assert.equal(addressChange(row, e, { ...feed, unsure: 'is it about AI safety?' }, own), 'New Hall', 'it is on the site already');
  assert.equal(addressChange({ ...row, address: '' }, e, { ...feed, unsure: 'is it about AI safety?' }), null);
  assert.equal(addressChange({ ...row, via: 'post' }, e, feed, own), null);
  assert.equal(addressChange({ ...row, address: undefined }, { ...e, source: 'Other' }, feed), 'New Hall');
  assert.equal(addressChange({ ...row, address: '', city: '', country: '', online: true }, e, feed, own), null);
});

test('the address is on the page, in the calendar file and in the data for search engines, as text', () => {
  const [e] = listedEvents([{ id: 'x', title: 'Evening', start: '2027-03-12', end: '2027-03-12', city: 'Berlin', country: 'Germany', address: 'Hall <b>7</b>, "A" Str. 1', online: true, type: 'Meetup',
    organizer: '', cost: '', time: '18:30 CET', source: 'check', via: 'auto', status: 'published', url: 'https://example.org' }]);
  assert.equal(e.address, 'Hall <b>7</b>, "A" Str. 1, Berlin, Germany');
  const { body } = answer({ event: 'x' }, [e], Date.parse('2027-03-10T12:00:00Z'));
  assert.match(body, /<dt>Address<\/dt><dd><a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Hall[^"<]*"[^>]*>Hall &lt;b&gt;7&lt;\/b&gt;, &quot;A&quot; Str\. 1, Berlin, Germany<\/a>/);
  assert.doesNotMatch(body, /<b>7/);
  const file = buildEvent(e).replace(/\r\n /g, '');
  assert.match(file, /LOCATION:Hall <b>7<\/b>\\, "A" Str\. 1\\, Berlin\\, Germany\r\n/);
  assert.match(file, /People can also join online/);
  assert.equal(new URL(googleLink(e)).searchParams.get('location'), e.address);
  assert.equal(eventData(e).location[0].address.streetAddress, e.address);
});

test('an address that repeats its city, state and country says each once', () => {
  const is = (given, country, want) => assert.equal(cleanAddress(given, country), want);
  is('Boston Public Library, 700 Boylston St, Boston, MA 02116, USA, Boston, MA, Boston, MA, us', 'USA', 'Boston Public Library, 700 Boylston St, Boston, MA 02116, USA');
  is('The Amazing Brentwood, 4567 Lougheed Hwy, Burnaby, BC V5C 3Z6, Canada, Burnaby, BC, Burnaby, BC, ca', 'Canada', 'The Amazing Brentwood, 4567 Lougheed Hwy, Burnaby, BC V5C 3Z6, Canada');
  is('Altes Rathaus, Rathauspl. 2-4, 79098 Freiburg im Breisgau, Germany, Freiburg im Breisgau, BW, Freiburg im Breisgau, BW, de', 'Germany', 'Altes Rathaus, Rathauspl. 2-4, 79098 Freiburg im Breisgau, Germany');
  is('34-35 Hatton Garden, 34-35 Hatton Garden, London, England, GB', 'UK', '34-35 Hatton Garden, London, England, UK');
  is('The Ten Bells, 247 Broome Street, New York, NY, New York, NY, US', 'USA', 'The Ten Bells, 247 Broome Street, New York, NY, USA');
  is('Venue, 1 Peachtree St, Atlanta, Georgia, USA', 'USA', 'Venue, 1 Peachtree St, Atlanta, Georgia, USA');
  is('TBD, TBD', 'USA', '');
  is('Por decidir', 'Spain', '');
  is('TBD, Washington, DC', 'USA', '');
});
