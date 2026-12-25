import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventLink } from '../lib/event-link.js';
import { buildCalendar } from '../lib/calendar.js';
import { listedEvents } from '../lib/listed.js';
import { answer } from '../lib/pages.js';

const CZ = '24db6e4f75a3f41c70a5001e1ec9eb278705a03491db2b4c436e21bb95e578ed';
const eid = (text) => Buffer.from(text).toString('base64').replace(/=+$/, '');

test('an event of a Google Calendar leads to the page of its group', () => {
  const page = 'https://www.pauseai.cz/udalosti/calendar';
  for (const url of [
    `https://calendar.google.com/event?eid=${eid(`abc ${CZ}@group.calendar.google.com`)}`,
    `https://calendar.google.com/calendar/event?eid=${eid(`abc_20261225T160000Z ${CZ}@g`)}`,
    `https://www.google.com/calendar/event?eid=${eid(`abc ${CZ}@g`)}`,
  ]) assert.equal(eventLink(url), page, url);
  assert.equal(eventLink(`https://calendar.google.com/calendar/event?eid=${eid('abc vaisi.club@m')}`), 'https://vaisi.substack.com/');
});

test('a Google Calendar without a page gives no link, and every other address stays as it is', () => {
  for (const url of [`https://calendar.google.com/event?eid=${eid('abc other@g')}`, `https://calendar.google.com/event?eid=${eid('abc constructor@g')}`,
    'https://calendar.google.com/event?eid=%%%', 'https://calendar.google.com/calendar/u/0/r']) assert.equal(eventLink(url), '', url);
  for (const url of ['https://luma.com/x', 'https://sites.google.com/view/x', 'https://docs.google.com/forms/d/e/x/viewform', '', 'no address']) assert.equal(eventLink(url), url);
});

test('every Google Calendar in sources.json has the page of its group', () => {
  const { sources } = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'));
  const google = sources.filter((s) => /^https:\/\/calendar\.google\.com\//.test(s.url));
  assert.ok(google.length);
  for (const s of google) assert.match(eventLink(s.url), /^https:\/\/(?!calendar\.google)/, `${s.name}: add its page to lib/event-link.js`);
});

// The button that adds an event to a Google Calendar is another kind of link: it opens a new, filled-in event.
test('no page, feed or list of the site leads to Google\'s event page', () => {
  const url = `https://calendar.google.com/event?eid=${eid(`abc ${CZ}@group.calendar.google.com`)}`;
  const row = { id: 'x', title: 'Student meeting', start: '2026-12-25', end: '2026-12-25', city: '', country: 'Czech Republic', online: false, type: 'Meetup', organizer: 'PauseAI CZ', time: '17:00 CET', source: 'PauseAI', via: 'auto', status: 'published', url };
  const events = listedEvents([row]);
  assert.equal(events[0].url, 'https://www.pauseai.cz/udalosti/calendar');
  const { body } = answer({ event: 'x' }, events, Date.parse('2026-12-24T12:00:00Z'));
  assert.match(body, /class="go" href="https:\/\/www\.pauseai\.cz\/udalosti\/calendar"/);
  const feed = buildCalendar(events, { place: '', org: '', endorser: '', incOnline: true });
  assert.match(feed, /URL:https:\/\/www\.pauseai\.cz/);
  assert.ok(![body, feed].some((text) => /calendar\.google\.com(?!\/calendar\/render\?action=TEMPLATE&)/.test(text)));
});
