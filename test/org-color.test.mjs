import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the homepage and the pages of events keep one blue accent', () => {
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/page.css', import.meta.url), 'utf8');
  const pages = readFileSync(new URL('../lib/pages.js', import.meta.url), 'utf8');
  assert.match(home, /background:color-mix\(in srgb,var\(--pick\) 45%,transparent\)/);
  assert.match(css, /background:color-mix\(in srgb,var\(--pick\) 45%,transparent\)/);
  assert.match(home, /Faded = past/);
  assert.doesNotMatch(home, /function fallbackColor\(/);
  assert.doesNotMatch(pages, /org-color/);
});
