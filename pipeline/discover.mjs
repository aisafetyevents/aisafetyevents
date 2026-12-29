// Once a week, or when started by hand: looks for calendars that sources.json does not have yet and writes them, best
// first, into one GitHub issue. It proposes; a person or an agent checks and adds them. Five trails lead to a calendar:
//   communities  the groups on AISafety.com: the address they give, their website and its events page
//   events       every event on the site that came from a list or was added by hand: the calendar it belongs to
//   lists        pages that name local groups (LISTS)
//   organizations  the other organizations on AISafety.com's map, such as campaigns: their website and its events page
//   partners     events that a calendar we read shows: some belong to another group, which has a calendar of its own
// It also counts how many active communities are read, which is the site's number for coverage.
// Usage: node pipeline/discover.mjs (without GITHUB_TOKEN, or on a branch, it only prints the list)
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { blockedPage, feedAddress } from './adapters.mjs';
import { calendarLinks, each, eventPages, kindOf, likely, resolveAll, sourceKey, weigh } from './leads.mjs';
import { findIssue, saveIssue } from './github.mjs';

const COMMUNITIES = 'https://aisafety.com/api/v1/communities';
const ORGANIZATIONS = 'https://aisafety.com/api/v1/organizations';
const PARTNERS = 80; // events opened in one run for the last trail; the next run goes on from there
const EVENTS = 'https://aisafetyevents.com/api/events';
// follow: the pages of single groups that a list links to, where their calendars are.
const LISTS = [
  { url: 'https://act.controlai.org/actions/join-a-local-group', follow: /act\.controlai\.org\/groups\/[\w-]+$/ },
  { url: 'https://pauseai.uk/events', follow: /pauseai\.uk\/(cambridge|leicester|london|manchester|oxford|scotland|west-of-england)$/ },
  { url: 'https://safeaigermany.org/programmes/local-groups/', follow: /^https:\/\/(?!safeaigermany)[^/]*(ai-?safety|safe-?ai|hertie|ais-)[^/]*(\/en)?$/ },
  { url: 'https://pauseai.info/communities' },
  { url: 'https://www.aisafety.com/communities' },
];
// Sites with many groups on one host, where a known host says nothing about the group.
const SHARED = /(^|\.)(luma\.com|lu\.ma|meetup\.com|google\.com|eventbrite\.[a-z.]+|github\.com|linktr\.ee|notion\.(so|site)|substack\.com|lesswrong\.com|effectivealtruism\.org|aisafety\.com|pauseai\.info|facebook\.com)$/;
const CHAT = /(^|\.)(discord\.(gg|com)|whatsapp\.com|t\.me|telegram\.(me|org)|signal\.(group|me)|slack\.com|facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|reddit\.com|groups\.google\.com|docs\.google\.com|forms\.gle)$/;

const hostOf = (url) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
export const isHttps = (url) => /^https:\/\//.test(url) && Boolean(hostOf(url));

// Looks at every trail. load(url) gives a page's text or throws.
export async function discover({ communities, organizations = [], events, sources, declined = [], lists = LISTS, today, load }) {
  const known = new Set([...sources, ...declined].map((s) => sourceKey(s.url)));
  const own = (list) => new Set(list.map((s) => hostOf(s.url)).filter((h) => h && !SHARED.test(h)));
  const hosts = own(sources);
  const refused = own(declined);
  const active = communities.filter((c) => c?.name && c.activityLevel !== 'Inactive')
    .map((c) => ({ name: String(c.name), place: c.location || c.scope || '', url: String(c.joinLink || ''), state: '' }));
  const leads = [];
  // An organization counts for leads only: the number for coverage is about communities.
  const listed = new Set(active.map((c) => hostOf(c.url)).filter((h) => !SHARED.test(h)));
  const others = organizations.filter((o) => o?.title && o.status !== 'Inactive' && isHttps(o.link) && !listed.has(hostOf(o.link)))
    .map((o) => ({ name: String(o.title), place: '', url: o.link, state: '', campaigns: /advocacy/i.test([].concat(o.category || []).join()) }));

  await each([...active, ...others], 8, async (c) => {
    if (!isHttps(c.url)) { c.state = 'no address'; return; }
    if (kindOf(c.url)) { leads.push({ url: c.url, via: c.name, site: c.url }); return; }
    if (hosts.has(hostOf(c.url))) { c.state = 'read'; return; }
    if (refused.has(hostOf(c.url))) { c.state = 'declined'; return; }
    if (CHAT.test(hostOf(c.url))) { c.state = 'chat only'; return; }
    let html;
    try { html = await load(c.url); } catch (err) { c.state = `not opened: ${err.message}`; return; }
    if (blockedPage(html)) { c.state = 'not opened: a browser check'; return; }
    const pages = eventPages(html, c.url);
    let found = calendarLinks(html);
    for (const page of pages) found = [...found, ...calendarLinks(await load(page).catch(() => ''))];
    for (const url of found) leads.push({ url, via: c.name, site: c.url });
    if (!found.length) c.state = pages.length ? 'events page' : 'no events found';
    c.page = pages[0] || '';
  });

  const lost = [];
  const textOf = (url) => load(url).catch((err) => { lost.push({ url, why: err.message }); return ''; });
  for (const { url, follow } of lists) {
    const html = await textOf(url);
    const pages = follow ? [...new Set([...html.matchAll(/href=["']([^"'#?]+)/g)].map((m) => new URL(m[1], url).href.replace(/\/$/, '')).filter((u) => follow.test(u)))] : [];
    for (const page of [url, ...pages]) for (const f of calendarLinks(page === url ? html : await textOf(page))) leads.push({ url: f, via: page === url ? `the list on ${hostOf(url)}` : page.replace('https://', ''), ...(page !== url && { site: page }) });
  }

  const feeds = new Set(sources.filter((s) => s.kind === 'ics').map((s) => s.name));
  const shown = new Map(); // one date of each series
  for (const e of events) {
    const url = String(e.url || '');
    if (!isHttps(url)) continue;
    if (feeds.has(e.source)) { if (/luma\.com|lu\.ma/.test(url)) shown.set(`${e.source}|${e.title}`, { url, via: `event "${e.title}"`, single: true }); continue; }
    if (/\/(event\/evt-|events\/)/.test(url) || kindOf(url)) leads.push(...(/luma\.com|lu\.ma|meetup\.com/.test(url) ? [{ url, via: `event "${e.title}"`, single: true }] : []));
    else if (/eventbrite\.[a-z.]+\/e\//.test(url)) leads.push(...calendarLinks(await load(url).catch(() => '')).filter((u) => /\/o\//.test(u)).map((u) => ({ url: u, via: `event "${e.title}"`, single: true })));
  }

  const partners = [...shown.values()];
  const from = partners.length > PARTNERS ? (Math.floor(Date.parse(today) / 864e5) * PARTNERS) % partners.length : 0;
  leads.push(...[...partners.slice(from), ...partners.slice(0, from)].slice(0, PARTNERS));

  // A source under the address people know (luma.com/some-group) is also read when a lead names the feed behind it.
  await each(sources.filter((s) => ['luma', 'google'].includes(s.kind)), 2, async (s) => {
    // A source that cannot be opened shows in "Source health". Here it only means that its feed stays unknown.
    try { known.add(sourceKey(await feedAddress(s, load))); } catch { /* see above */ }
  });

  const { open, read, lost: unresolved } = await resolveAll(leads, known, load);
  lost.push(...unresolved);
  const calendars = [];
  await each(open, 4, async (item) => {
    try { calendars.push({ ...item, via: [...item.via], ...weigh(await load(item.feed), today, { kind: item.kind, url: item.feed }) }); } catch (err) { lost.push({ url: item.url, why: err.message }); }
  });
  const waiting = new Set(calendars.flatMap((c) => c.via));
  for (const c of active) if (!c.state) c.state = read.has(c.name) ? 'read' : waiting.has(c.name) ? 'calendar not read' : 'calendar not opened';
  calendars.sort((a, b) => Number(likely(b)) - Number(likely(a)) || b.ahead - a.ahead || b.about - a.about);
  return { active, others, calendars, lost };
}

// Fetches one page at a time from each site, with a pause between them. Luma refuses a caller that asks too fast; then
// this waits, and stops asking that site when waiting did not help. Everything ends in time for the issue to be written.
export function gentle(get, { pause = (ms) => new Promise((done) => setTimeout(done, ms)), now = Date.now, limitMs = 11 * 60000 } = {}) {
  const cache = new Map();
  const queue = new Map();
  const refused = new Map();
  const until = now() + limitMs;
  const ask = async (url, site) => {
    for (let i = 0; ; i++) {
      if (now() > until) throw new Error('no time left in this run');
      if ((refused.get(site) || 0) > 2) throw new Error('HTTP 429');
      await pause(site === 'luma' ? 1200 : 200);
      const res = await get(url);
      if (res.status !== 429) {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        refused.delete(site);
        return res.text();
      }
      refused.set(site, (refused.get(site) || 0) + 1);
      if (i === 2) throw new Error('HTTP 429');
      await pause(Math.min(Number(res.headers.get('retry-after')) || 30 * (i + 1), 90) * 1000);
    }
  };
  return (url) => {
    const site = /(^|\.)(luma\.com|lu\.ma)$/.test(new URL(url).host) ? 'luma' : new URL(url).host;
    if (!cache.has(url)) {
      const turn = (queue.get(site) || Promise.resolve()).catch(() => {}).then(() => ask(url, site));
      queue.set(site, turn);
      cache.set(url, turn);
    }
    return cache.get(url);
  };
}

const text = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[|[\]<`]/g, ' ').replace(/@/g, '@\u200b').trim().slice(0, 120);
const count = (list, state) => list.filter((c) => c.state.startsWith(state)).length;

const reasons = (lost) => Object.entries(Object.groupBy(lost, (l) => text(l.why))).map(([why, list]) => `- ${list.length} links to calendars or events: ${why}, such as <${list[0].url}>`);

export function discoveryBody({ active, others = [], calendars, lost }) {
  const place = (c) => (c.place ? `, ${text(c.place)}` : '');
  // The calendar of one person, known only for an event that is on the site already, is no lead.
  const worth = calendars.filter((c) => c.name || !c.single || c.ahead > 1);
  const good = worth.filter(likely);
  const other = worth.filter((c) => !likely(c));
  const unseen = active.filter((c) => c.state === 'no events found');
  const pages = active.filter((c) => c.state === 'events page');
  const shut = active.filter((c) => /^(not opened|calendar not opened)/.test(c.state));
  const read = count(active, 'read');
  const reachable = active.filter((c) => !/^(no |chat only)/.test(c.state)).length;
  const from = (c) => `${text(c.via[0])}${c.via.length > 1 ? ` and ${c.via.length - 1} more` : ''}`;
  const fold = (title, lines) => (lines.length ? ['', `<details><summary>${title} (${lines.length})</summary>`, '', ...lines, '', '</details>'] : []);
  return [
    `**Coverage:** ${read} of the ${reachable} active communities on [AISafety.com](https://www.aisafety.com/communities) with an events page or a calendar are read. ${count(active, 'chat only')} more only have a chat or social page, and on the sites of ${count(active, 'no ')} our reader saw no events.`,
    '', 'Written by "Find new communities"; edits here are overwritten.',
    ...(good.length ? ['', '**Calendars about AI safety that are not read yet.** Check the group, then add the line to `sources.json`, or put the address under `declined` there with the reason:', '',
      ...good.flatMap((c) => [`- ${text(c.name || c.via[0])}: ${c.ahead} ahead, ${c.about} of ${c.total} about AI safety. Found through ${from(c)}${c.site ? `, <${c.site}>` : ''}`, '  ```json', `  ${JSON.stringify({ name: text(c.name || c.via[0]), url: c.feed, kind: c.kind === 'jsonld' ? 'jsonld' : 'ics' })}`, '  ```'])] : []),
    ...fold('Communities with an events page but no calendar', pages.map((c) => `- ${text(c.name)}${place(c)}: <${c.page}>`)),
    ...fold('Campaigns with an events page but no calendar', others.filter((c) => c.campaigns && c.state === 'events page').map((c) => `- ${text(c.name)}: <${c.page}>`)),
    ...fold('Communities on whose site our reader saw no events', unseen.map((c) => `- ${text(c.name)}${place(c)}: <${c.url}>`)),
    ...fold('Calendars mostly about other things: look for single events', other.map((c) => `- ${text(c.name || c.via[0])}: ${c.ahead} ahead, ${c.about} of ${c.total} about AI safety, <${c.feed}>. Found through ${from(c)}`)),
    ...fold('Could not be opened', [...shut.map((c) => `- ${text(c.name)}${place(c)}: <${c.url}> (${text(c.state)})`), ...reasons(lost)]),
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const load = gentle(async (url) => fetch(url, { headers: { 'user-agent': 'aisafetyevents.com calendar (+https://github.com/aisafetyevents/aisafetyevents)' }, signal: AbortSignal.timeout(20000) }));
  const { data } = JSON.parse(await load(COMMUNITIES));
  if (!Array.isArray(data) || !data.length) throw new Error('The list of communities is empty');
  const { data: organizations } = JSON.parse(await load(ORGANIZATIONS));
  if (!Array.isArray(organizations) || !organizations.length) throw new Error('The list of organizations is empty');
  const live = JSON.parse(await load(EVENTS));
  const { sources, declined } = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
  const found = await discover({ communities: data, organizations, events: live.events || live, sources, declined, today: new Date().toISOString().slice(0, 10), load });
  console.log(`${data.length} communities, ${found.calendars.length} calendars not read yet\n\n${discoveryBody(found)}`);
  for (const c of found.active) console.log(`  community ${c.name} | ${c.state} | ${c.url}`);
  for (const c of found.others) console.log(`  organization ${c.name} | ${c.state} | ${c.url}`);
  if (process.env.GITHUB_TOKEN && (process.env.GITHUB_REF_NAME || 'main') === 'main') {
    await saveIssue(await findIssue('discovery'), { name: 'discovery', title: 'Communities whose events may be missing', body: discoveryBody(found) });
  }
}
