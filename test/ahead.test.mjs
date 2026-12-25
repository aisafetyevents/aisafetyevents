import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneAtATime, readAhead } from '../pipeline/ahead.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('sources are read a few at a time and handed over in order, and a failing one costs only itself', async () => {
  let running = 0;
  let most = 0;
  const get = readAhead([30, 1, 10, 1, 1], 3, async (ms) => {
    most = Math.max(most, ++running);
    await wait(ms);
    running--;
    if (ms === 10) throw new Error('broken');
    return ms;
  });
  await wait(20); // the error comes before anyone asks for it
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(await get(i).catch((e) => e.message));
  assert.deepEqual(seen, [30, 1, 'broken', 1, 1]);
  assert.equal(most, 3);
});

test('one site gets one request at a time, whatever its address, and goes on after an error', async () => {
  const running = new Map();
  let clash = false;
  const load = oneAtATime(async ({ url }) => {
    const site = url.includes('other') ? 'other' : 'luma';
    if (running.get(site)) clash = true;
    running.set(site, true);
    await wait(3);
    running.set(site, false);
    if (url.endsWith('bad')) throw new Error('HTTP 500');
    return url;
  }, { pauseMs: 1 });
  const urls = ['https://api.lu.ma/1', 'https://luma.com/bad', 'https://lu.ma/3', 'https://other.example/'];
  const got = await Promise.allSettled(urls.map((url) => load({ url })));
  assert.deepEqual(got.map((g) => g.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  assert.equal(clash, false);
});
