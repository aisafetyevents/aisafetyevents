import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ORGS from '../orgs.js';
import { contrast, fallbackColor, knownColor, paint, sourceColor } from '../lib/org-color.js';

test('a known organization keeps its brand color as the source, and every fill can be read', () => {
  for (const org of ORGS) {
    if (org.color) assert.equal(knownColor(org.name), org.color);
    for (const dark of [false, true]) {
      const p = paint(org.name, dark);
      assert.ok(contrast(p.fill, p.on) >= 4.5, `${org.name} ${dark ? 'dark' : 'light'} fill contrast ${contrast(p.fill, p.on)}`);
    }
  }
});

test('PauseAI chapters share the PauseAI color', () => {
  for (const name of ['PauseAI UK', 'PauseAI Sverige', 'PauseAI Danmark (Søren Elverlin)', 'PauseAI Australia', 'PauseAI CZ Brno']) {
    assert.equal(sourceColor(name), sourceColor('PauseAI Global'), name);
    assert.equal(knownColor(name), '#ff9416', name);
  }
  assert.notEqual(sourceColor('People for a Pause'), sourceColor('PauseAI Global'));
});

test('an unknown organization gets the same fallback every time, and a readable fill', () => {
  assert.equal(fallbackColor('AI Safety Berlin'), fallbackColor('AI Safety Berlin'));
  assert.notEqual(fallbackColor('AI Safety Berlin'), fallbackColor('PauseAI Global'));
  assert.equal(sourceColor('AI Safety Berlin'), fallbackColor('AI Safety Berlin'));
  for (const dark of [false, true]) {
    const p = paint('AI Safety Berlin', dark);
    assert.equal(p.verified, false);
    assert.ok(contrast(p.fill, p.on) >= 4.5);
  }
});

test('the homepage uses the same fallback and contrast rule as lib/org-color.js', () => {
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  assert.match(home, /function fallbackColor\(/);
  assert.match(home, /function paint\(/);
  assert.match(home, /h\*33\+s\.charCodeAt/);
  assert.match(home, /Past days/);
  assert.match(home, /past-tag','Past'/);
  assert.match(home, /indexOf\('pauseai'\)/);
});
