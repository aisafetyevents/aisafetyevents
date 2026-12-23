// Once a week: compares the communities on AISafety.com with sources.json and lists, in one GitHub issue, those with a
// calendar that is not read yet and those that are new. It proposes; a person or an agent checks and adds them.
// Usage: node pipeline/discover.mjs (without GITHUB_TOKEN it only prints the list)
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { feedAddress } from './adapters.mjs';
import { closeIssue, findIssue, saveIssue } from './github.mjs';

const LIST = 'https://aisafety.com/api/v1/communities';
const NEW_DAYS = 14;

// The kind of source an address can be, or '' when its events have to be found by hand.
export function kindOf(url) {
  if (/^https:\/\/(www\.)?(lu\.ma|luma\.com)\/(?!event\/|e\/)[\w-]+/i.test(url)) return 'luma';
  if (/^https:\/\/(www\.)?meetup\.com\/(?!topics\/|find\/)[\w-]+/i.test(url)) return 'meetup';
  if (/^https:\/\/calendar\.google\.com\/calendar\//i.test(url)) return 'google';
  if (/^https:\/\/(www\.)?eventbrite\.[a-z.]+\/o\//i.test(url)) return 'jsonld';
  return '';
}

// One key for every way to write the address of a calendar.
export const sourceKey = (url) => (url.match(/\bcal-\w+/) || url.toLowerCase().match(/meetup\.com\/[\w-]+/) || [url.toLowerCase().replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')])[0];

export async function unread(communities, sources, today, resolve) {
  const known = new Set(sources.map((s) => sourceKey(s.url)));
  const calendars = [];
  const fresh = [];
  for (const c of communities) {
    if (!c?.name || c.activityLevel === 'Inactive') continue;
    const url = String(c.joinLink || '');
    const item = { name: c.name, place: c.location || c.scope || '', url };
    const kind = kindOf(url);
    if (kind) {
      const feed = kind === 'jsonld' ? url : await resolve({ kind, url }).catch(() => '');
      if (feed && !known.has(sourceKey(feed))) calendars.push({ ...item, kind });
    } else if (/^https:/.test(url) && Date.parse(today) - Date.parse(c.dateAdded) < NEW_DAYS * 864e5) fresh.push(item);
  }
  return { calendars, fresh };
}

const text = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[|[\]<`]/g, ' ').replace(/@/g, '@\u200b').trim().slice(0, 120);
export function discoveryBody({ calendars, fresh }) {
  const line = (c) => `- ${text(c.name)}${c.place ? `, ${text(c.place)}` : ''}: <${encodeURI(decodeURI(c.url)).replace(/[<>\s]/g, '')}>`;
  return [`From the [communities on AISafety.com](https://www.aisafety.com/communities). Written once a week; edits here are overwritten.`,
    ...(calendars.length ? ['', '**Calendars that are not read yet.** Check that the group is about AI safety, then add the line to `sources.json`:', '',
      ...calendars.flatMap((c) => [line(c), '  ```json', `  ${JSON.stringify({ name: text(c.name), url: c.url, kind: c.kind })}`, '  ```'])] : []),
    ...(fresh.length ? ['', `**Added in the last ${NEW_DAYS} days, without a calendar we can read.** Look for an events page:`, '', ...fresh.map(line)] : [])].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const load = async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': 'aisafetyevents.com calendar (+https://github.com/aisafetyevents/aisafetyevents)' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.text();
  };
  const { data } = JSON.parse(await load(LIST));
  if (!Array.isArray(data) || !data.length) throw new Error('The list of communities is empty');
  const { sources } = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
  const found = await unread(data, sources, new Date().toISOString().slice(0, 10), (src) => feedAddress(src, load));
  const count = found.calendars.length + found.fresh.length;
  console.log(`${data.length} communities, ${found.calendars.length} calendars not read yet, ${found.fresh.length} new without one\n\n${discoveryBody(found)}`);
  if (process.env.GITHUB_TOKEN) {
    const issue = await findIssue('discovery');
    if (count) await saveIssue(issue, { name: 'discovery', title: 'Communities whose events may be missing', body: discoveryBody(found) });
    else if (issue) await closeIssue(issue);
  }
}
