// Reads the live site as a visitor and as another site would, and fails when something is wrong. It changes nothing.
//   node scripts/check-live.mjs [https://aisafetyevents.com]
import { eventProblems, freshProblems } from '../lib/live.js';

const SITE = (process.argv[2] || 'https://aisafetyevents.com').replace(/\/$/, '');
const problems = [];

// A second try a little later, so that one lost connection is not reported as an outage.
async function get(path) {
  const ask = () => fetch(SITE + path, { headers: { 'user-agent': 'aisafetyevents.com live check' }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
  let began = Date.now();
  let res = await ask().catch(() => null);
  if (!res || res.status >= 500) {
    await new Promise((done) => setTimeout(done, 20000));
    began = Date.now();
    res = await ask();
  }
  return { status: res.status, headers: res.headers, text: await res.text(), ms: Date.now() - began };
}

async function check(path, look) {
  try {
    const res = await get(path);
    const found = [].concat(look(res) || []).filter(Boolean);
    problems.push(...found.map((p) => `${path}: ${p}`));
    // HIT or STALE came from a stored copy, MISS had to wait for the server and the database.
    console.log(`${found.length ? 'FAIL' : 'ok  '} ${path}  ${res.ms} ms ${res.headers.get('x-vercel-cache') || ''}`.trimEnd());
    return res;
  } catch (err) {
    problems.push(`${path}: ${err.message}`);
    console.log(`FAIL ${path}`);
    return null;
  }
}
const page = (words) => (r) => [r.status !== 200 && `HTTP ${r.status}`, !r.text.includes(words) && `"${words}" is not on the page`];

await check('/', (r) => [...page('AI safety events')(r), !/rel="canonical"/.test(r.headers.get('link') || '') && 'no canonical address for search engines']);
await check('/?endorsedBy=stair', page('AI safety events'));
await check('/in/world', page('coming up'));
await check('/in/usa/bay-area', page('in the San Francisco Bay Area'));
await check('/in/usa/california', page('in California, USA'));
await check('/action', page('Take action'));
await check('/developers', page('/api/v1/events'));
await check('/embed?city=Berlin', page('AI safety events'));
await check('/sitemap.xml', page('/event/'));
await check('/stair', (r) => !/endorsedBy=stair/i.test(r.headers.get('location') || '') && `HTTP ${r.status}, and it does not lead to the events of Stop The AI Race`);
await check('/api/cities?q=geneva', page('Geneva, Switzerland'));
await check('/api/events', (r) => [r.status !== 200 && `HTTP ${r.status}`, !(JSON.parse(r.text).events?.length > 0) && 'no events']);
await check('/api/groups?city=Toronto&country=Canada', (r) => [r.status !== 200 && `HTTP ${r.status}`, !(JSON.parse(r.text).groups?.length > 0) && 'no groups']);
await check('/api/events.ics', page('BEGIN:VEVENT'));
const api = await check('/api/v1/events', (r) => [
  r.status !== 200 && `HTTP ${r.status}`,
  r.headers.get('access-control-allow-origin') !== '*' && 'closed to scripts of other sites',
  ...eventProblems(JSON.parse(r.text).events), ...freshProblems(JSON.parse(r.text).sourcesReadAt),
]);
await check('/api/v1/events?type=talk', (r) => JSON.parse(r.text).events?.some((e) => e.type !== 'Talk') && 'the filter by type lets others through');
await check('/api/v1/events?typ=talk', (r) => r.status !== 400 && 'a wrong parameter gets no error');
const first = api && JSON.parse(api.text).events?.[0];
if (first) await check(new URL(first.page).pathname, (r) => r.status !== 200 && `HTTP ${r.status}`);

for (const p of problems) console.log(process.env.GITHUB_ACTIONS ? `::error::${p.replace(/[\r\n]+/g, ' ')}` : p);
if (problems.length) process.exitCode = 1;
else console.log('The live site works.');
