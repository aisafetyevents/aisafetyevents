import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isQuick } from '../lib/quick.js';

const { sources } = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));

test('the quick read takes every feed and leaves the web pages to the full read', () => {
  assert.ok(isQuick({ kind: 'ics' }) && isQuick({ kind: 'luma' }) && isQuick({ kind: 'catalog' }) && isQuick({ kind: 'file' }));
  assert.ok(!isQuick({ kind: 'html' }) && !isQuick({ kind: 'render' }));
  assert.ok(sources.filter(isQuick).length > sources.length / 2);
  assert.ok(sources.filter(isQuick).some((s) => s.path === 'data/found.json')); // read first, so that what was checked by hand wins
});

test('the workflow starts the next read only after a real one on main, and only when due', async () => {
  const yml = await readFile(new URL('../.github/workflows/ingest.yml', import.meta.url), 'utf8');
  const again = yml.slice(yml.indexOf('\n  again:'));
  assert.match(again, /if: github\.ref == 'refs\/heads\/main' && !inputs\.dry/);
  assert.match(again, /inputs\[due\]=true/); // else two chains would read twice as often, and a missing timer would never stop
  const publish = yml.slice(yml.indexOf('\n  publish:'), yml.indexOf('\n  again:'));
  assert.match(publish, /npm test/); // a snapshot is not merged past a failing test
  assert.match(publish, /gh pr merge --squash --delete-branch/);
  assert.match(publish, /gh workflow run cloudflare.yml --ref main/); // a merge by GITHUB_TOKEN does not start the deploy
  assert.match(publish, /gh workflow run live.yml --ref main/);
  assert.match(publish, /\^\(test\|phone\)/); // Vercel currently fails on main too, so it is not a merge gate
});
