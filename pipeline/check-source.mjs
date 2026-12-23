// Tells whether a calendar can be read, before it goes into sources.json. It uses no key and no database.
// Usage: node pipeline/check-source.mjs https://luma.com/your-group ["Name of the group"] [kind]
import { readFile } from 'node:fs/promises';
import { loadSource, closeBrowser } from './extract.mjs';
import { kindOf, sourceKey } from './discover.mjs';
import { feedAddress } from './adapters.mjs';

const [url, name = 'Name of the group', given] = process.argv.slice(2);
if (!/^https:\/\//.test(url || '')) throw new Error('Give an address that starts with https://');
const kind = given || kindOf(url) || (/lesswrong\.com|forum\.effectivealtruism\.org/.test(url) ? 'forum' : /\.ics(\?|$)|\/ics\/|\/ical\/?$/.test(url) ? 'ics' : 'html');
const { sources } = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
const load = async (u) => (await fetch(u, { signal: AbortSignal.timeout(30000) })).text();
const feed = ['luma', 'meetup', 'google'].includes(kind) ? await feedAddress({ kind, url }, load) : url;
const twin = sources.find((s) => sourceKey(s.url) === sourceKey(feed) || sourceKey(s.url) === sourceKey(url));
if (twin) console.log(`Already in sources.json as "${twin.name}"`);

const content = await loadSource({ name, url, kind });
await closeBrowser();
if (content.refs) {
  console.log(content.note);
  for (const r of [...content.refs.values()].slice(0, 15)) {
    const [t] = r.times;
    console.log(`  ${t.start?.day || new Date(t.start?.ms).toISOString().slice(0, 16)}${r.times.length > 1 ? ` and ${r.times.length - 1} more dates` : ''}  ${r.title}  ${r.url || t.link || 'no link'}`);
  }
} else console.log(`Readable as text (${JSON.stringify(content.parts || content.lines || content).length} characters). A dry run shows which events the model finds.`);
for (const p of content.problems || []) console.log('Problem:', p);
if (!twin) console.log(`\n${JSON.stringify({ name, url, kind })}`);
