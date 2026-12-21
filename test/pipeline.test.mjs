import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, findDuplicate, cleanUrl } from '../lib/normalize.js';
import { icsToText, icsFeedText, htmlToText, jsonToText, extract } from '../pipeline/extract.mjs';
import { screen } from '../lib/llm.js';

test('normalize keeps valid events and builds id and dedupe key', () => {
  const e = normalize({ title: '  PauseAI   London Meetup ', start: '2027-01-13', url: 'https://lu.ma/abc?utm_source=x', city: 'London', country: 'UK', type: 'Meetup' });
  assert.equal(e.title, 'PauseAI London Meetup');
  assert.equal(e.id, '2027-01-13-pauseai-london-meetup');
  assert.equal(e.url, 'https://lu.ma/abc');
  assert.equal(e.end, '2027-01-13');
  assert.equal(e.dedupeKey, '2027-01-13|pauseai-london');
});

test('normalize rejects missing date, bad link, and resolves relative links', () => {
  assert.equal(normalize({ title: 'X', start: 'soon', url: 'https://a.b' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'http://a.b' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'javascript:alert(1)' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: '/aisafety-iq97' }, { base: 'https://luma.com/mox' }).url, 'https://luma.com/aisafety-iq97');
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'https://a.b', type: 'Party' }).type, 'Other');
});

test('duplicates are caught across sources by link, key and near-identical titles', () => {
  const existing = [normalize({ title: 'TuesdayPauseday: UK online meetup. Can we solve alignment?', start: '2027-01-19', url: 'https://lu.ma/yioiajn5' })];
  const sameLink = normalize({ title: 'Something else', start: '2027-01-19', url: 'https://lu.ma/yioiajn5' });
  const reworded = normalize({ title: 'TuesdayPauseday - UK online meetup - Can we solve alignment?', start: '2027-01-19', url: 'https://allai.events/event/x' });
  const otherDay = normalize({ title: 'TuesdayPauseday - UK online meetup - Can we solve alignment?', start: '2027-01-26', url: 'https://allai.events/event/y' });
  const different = normalize({ title: 'Canvass to Pause AI Oxford', start: '2027-01-19', url: 'https://lu.ma/zzz' });
  assert.ok(findDuplicate(sameLink, existing));
  assert.ok(findDuplicate(reworded, existing));
  assert.equal(findDuplicate(otherDay, existing), null);
  assert.equal(findDuplicate(different, existing), null);
});

test('cleanUrl strips tracking and invite codes', () => {
  assert.equal(cleanUrl('https://partiful.com/e/abc?c=KgJS2Nrp#x'), 'https://partiful.com/e/abc');
});

test('iCal feeds become one line per event, with folded lines joined', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:AI Safety Reading\r\n  Group\r\nDTSTART;TZID=Europe/Berlin:20270112T190000\r\nLOCATION:TU Berlin\\, Institut\r\nURL:https://luma.com/u07\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const text = icsToText(ics, { today: '2026-12-21' });
  assert.match(text, /EVENT: AI Safety Reading Group \| START: 20270112T190000 \(Europe\/Berlin\)/);
  assert.match(text, /LOCATION: TU Berlin, Institut \| URL: https:\/\/luma\.com\/u07/);
});

test('iCal loader drops past events and sorts upcoming ones before the 45k truncation', () => {
  const today = '2026-12-21';
  const past = [];
  for (let i = 0; i < 500; i++) {
    const title = `Past archive event ${String(i).padStart(3, '0')} ${'x'.repeat(80)}`;
    past.push(`BEGIN:VEVENT\nSUMMARY:${title}\nDTSTART:20240101T120000Z\nDTEND:20240101T130000Z\nEND:VEVENT`);
  }
  const ics = [
    'BEGIN:VCALENDAR',
    ...past,
    'BEGIN:VEVENT\nSUMMARY:Later upcoming workshop\nDTSTART:20270120T180000Z\nDTEND:20270120T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Soonest upcoming meetup\nDTSTART:20261222T180000Z\nDTEND:20261222T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Ended yesterday still kept\nDTSTART:20261220T180000Z\nDTEND:20261220T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Ended before yesterday dropped\nDTSTART:20261219T180000Z\nDTEND:20261219T200000Z\nEND:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
  const unfilteredPast = past.map((block) => {
    const title = block.match(/SUMMARY:(.*)/)[1];
    return `EVENT: ${title} | START: 20240101T120000Z (UTC) | END: 20240101T130000Z (UTC) | LOCATION:  | URL: `;
  }).join('\n');
  assert.ok(unfilteredPast.length > 45000, 'fixture must exceed the truncation limit if past events were kept');
  const text = icsFeedText(ics, today);
  assert.ok(text.length <= 45000);
  assert.match(text, /EVENT: Soonest upcoming meetup/);
  assert.match(text, /EVENT: Later upcoming workshop/);
  assert.match(text, /EVENT: Ended yesterday still kept/);
  assert.doesNotMatch(text, /Past archive event/);
  assert.doesNotMatch(text, /Ended before yesterday dropped/);
  assert.ok(text.indexOf('Soonest upcoming meetup') < text.indexOf('Later upcoming workshop'));
});

test('html keeps structured data and link targets, drops scripts', () => {
  const text = htmlToText('<html><script>evil()</script><script type="application/ld+json">{"name":"Talk","startDate":"2027-02-04"}</script><body><a href="/events/tiap">TIAP Brussels</a></body></html>');
  assert.match(text, /"startDate":"2027-02-04"/);
  assert.match(text, /\[\/events\/tiap\] TIAP Brussels/);
  assert.doesNotMatch(text, /evil/);
});

test('JSON APIs become one compact line per dated record', () => {
  const text = jsonToText(JSON.stringify({
    data: [
      { name: 'ARENA 10.0', startDate: '2027-03-01', endDate: '2027-03-31', location: 'London, UK', mode: 'In person', type: ['Bootcamp'], applicationsClose: '2027-01-15', url: 'https://arena.example/apply' },
      { name: 'Undated reading group', url: 'https://example.com/reading' },
    ],
  }));
  assert.match(text, /EVENT: ARENA 10.0 \| START: 2027-03-01 \| END: 2027-03-31/);
  assert.match(text, /APPLY_BY: 2027-01-15 \| URL: https:\/\/arena\.example\/apply/);
  assert.doesNotMatch(text, /Undated reading group/);
});

test('extract and screen pass untrusted content to the model and read its JSON verdict', async () => {
  const fake = async (system, user) => {
    assert.match(system, /untrusted data/);
    return user.startsWith('SOURCE:')
      ? { events: [{ title: 'Alignment Workshop', start: '2027-04-24', url: '/sf-aw', relevant: true, confidence: 0.9 }, { title: 'AI Sales Summit', start: '2027-04-25', url: '/x', relevant: false, confidence: 0.9 }] }
      : { keep: false, confidence: 0.95, category: 'spam', reason: 'advert' };
  };
  const found = await extract({ name: 'FAR.AI', url: 'https://www.far.ai/events' }, 'PAGE TEXT: ...', '2026-12-21', fake);
  assert.equal(found.length, 2);
  assert.equal(found.filter((r) => r.relevant).length, 1);
  const verdict = await screen({ title: 'Buy followers', start: '2027-01-01', url: 'https://spam.example' }, fake);
  assert.deepEqual(verdict, { keep: false, confidence: 0.95, category: 'spam', reason: 'advert' });
});
