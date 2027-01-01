import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import ORGS from '../orgs.js';
import { endorsers } from '../lib/endorse.js';
import { canonicalOrg } from '../lib/org.js';

const org = (slug, name, rules = {}) => ({ slug, name, ...rules });
const event = (id, organizer, via = 'auto') => ({ id, organizer, source: 'luma.com', via });

test('every entry in orgs.js is complete and refers to things that exist', () => {
  const slugs = ORGS.map((o) => o.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'repeated slug');
  assert.equal(new Set(ORGS.map((o) => o.name)).size, ORGS.length, 'repeated name');
  for (const { short = '', hue = 0, color = '', endorsesOrgs = [], include = [], exclude = [], ...o } of ORGS) {
    assert.deepEqual(Object.keys(o).sort(), ['name', 'slug'], `${o.slug}: unknown or missing field`);
    assert.match(o.slug, /^[a-z0-9][a-z0-9-]*$/);
    assert.notEqual(o.slug, 'api');
    assert.ok(short.length < o.name.length, `${o.slug}: short is not shorter than name`);
    assert.ok(hue >= 0 && hue < 360, `${o.slug}: hue must be 0 to 359`);
    if (color) assert.match(color, /^#[0-9a-f]{6}$/, `${o.slug}: color must be a hex value`);
    assert.equal(canonicalOrg(o.name), o.name, `${o.name} is not the name lib/org.js uses`);
    for (const s of endorsesOrgs) assert.ok(slugs.includes(s) && s !== o.slug, `${o.slug} endorses unknown org ${s}`);
    for (const id of [...include, ...exclude]) assert.match(id, /^\d{4}-\d{2}-\d{2}-/, `${o.slug}: bad event id ${id}`);
    assert.ok(!include.some((id) => exclude.includes(id)), `${o.slug} both includes and excludes an event`);
  }
});

test('an org endorses the events it runs, chapters included', () => {
  const orgs = [org('pauseai', 'PauseAI Global', { exclude: ['not-ours'] }), org('stair', 'Stop The AI Race')];
  assert.deepEqual(endorsers(event('x', 'PauseAI UK'), orgs), ['pauseai']);
  assert.deepEqual(endorsers(event('y', 'Someone else'), orgs), []);
  assert.deepEqual(endorsers(event('not-ours', 'Critics of PauseAI'), orgs), [], 'exclude corrects a wrong guess');
});

test('an org can endorse another org, except for single events', () => {
  const orgs = [org('stair', 'Stop The AI Race', { endorsesOrgs: ['pauseai'], exclude: ['skip'] }), org('pauseai', 'PauseAI Global')];
  assert.deepEqual(endorsers(event('a', 'PauseAI'), orgs), ['stair', 'pauseai']);
  assert.deepEqual(endorsers(event('skip', 'PauseAI'), orgs), ['pauseai']);
  assert.deepEqual(endorsers(event('b', 'Stop The AI Race'), orgs), ['stair'], 'endorsement is one-way');
});

test('an org can endorse a single event from any organizer', () => {
  const orgs = [org('stair', 'Stop The AI Race', { include: ['one'] })];
  assert.deepEqual(endorsers(event('one', 'Someone else'), orgs), ['stair']);
  assert.deepEqual(endorsers(event('two', 'Someone else'), orgs), []);
});

test('endorsement does not cascade', () => {
  const orgs = [org('a', 'A', { endorsesOrgs: ['b'] }), org('b', 'B', { endorsesOrgs: ['c'], include: ['one'] }), org('c', 'C')];
  assert.deepEqual(endorsers(event('x', 'C'), orgs), ['b', 'c']);
  assert.deepEqual(endorsers(event('one', 'D'), orgs), ['b']);
});

test('a publicly posted event is not endorsed on the strength of its organizer field', () => {
  const orgs = [org('stair', 'Stop The AI Race', { endorsesOrgs: ['pauseai'] }), org('pauseai', 'PauseAI Global', { include: ['checked'] })];
  assert.deepEqual(endorsers(event('spoof', 'PauseAI', 'post'), orgs), []);
  assert.deepEqual(endorsers(event('checked', 'PauseAI', 'post'), orgs), ['pauseai']);
});

test('the short-link redirect covers every org, in any case, and nothing else', async () => {
  const { redirects: [rule] } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(rule.destination, '/?endorsedBy=:org');
  const path = new RegExp('^' + rule.source.replace(':org', '').replace('{/}?', '/?') + '$');
  for (const o of ORGS) {
    assert.match('/' + o.slug, path);
    assert.match('/' + o.slug + '/', path);
    assert.match('/' + o.slug.toUpperCase(), path); // some QR code makers write capitals
  }
  for (const other of ['/', '/api/events', '/index.html', '/robots.txt', '/about', '/nonexistent-xyz', '/stairs', '/in', '/event']) assert.doesNotMatch(other, path);
});
