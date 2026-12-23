import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoveryBody, kindOf, sourceKey, unread } from '../pipeline/discover.mjs';

test('communities with a calendar that is not read yet are listed, known and inactive ones are not', async () => {
  const sources = [{ url: 'https://www.meetup.com/known-group/events/ical/' }, { url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1' }];
  const community = (name, joinLink, extra = {}) => ({ name, joinLink, activityLevel: 'Active', dateAdded: '2025-01-01', ...extra });
  const resolve = async ({ kind, url }) => (kind === 'luma' ? `https://api.lu.ma/ics/get?entity=calendar&id=${url.endsWith('/one') ? 'cal-1' : 'cal-2'}` : url);
  const found = await unread([
    community('Known', 'https://www.meetup.com/Known-Group/'), community('Read already', 'https://luma.com/one'), community('Not read', 'https://luma.com/two'),
    community('Asleep', 'https://luma.com/three', { activityLevel: 'Inactive' }), community('New [x](y) @a', 'https://new.example', { dateAdded: '2026-12-20' }), community('Old', 'https://old.example'),
  ], sources, '2026-12-23', resolve);
  assert.deepEqual([found.calendars.map((c) => c.name), found.fresh.map((c) => c.url)], [['Not read'], ['https://new.example']]);
  const body = discoveryBody(found);
  assert.match(body, /"url":"https:\/\/luma\.com\/two","kind":"luma"/);
  assert.ok(!body.includes('[x](y)') && !body.includes('@a'));
});

test('addresses are told apart by the kind of calendar behind them', () => {
  assert.deepEqual(['https://luma.com/mox', 'https://www.meetup.com/x/', 'https://calendar.google.com/calendar/embed?src=a', 'https://www.eventbrite.co.uk/o/x-1', 'https://luma.com/event/evt-1', 'https://discord.gg/x'].map(kindOf), ['luma', 'meetup', 'google', 'jsonld', '', '']);
  assert.equal(sourceKey('https://www.meetup.com/Some-Group/events/'), sourceKey('https://www.meetup.com/some-group/events/ical/'));
});
