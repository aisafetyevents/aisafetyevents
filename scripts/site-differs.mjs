// Says whether the live site shows something else than the site that was just built here: "yes" or "no" on stdout.
// The publish job (ingest.yml) asks after each read, so that a new event is up at once and a quiet read deploys nothing.
// It compares with the live site and not with the last deploy, so a deploy that failed is made up for by the next read.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const MAX_AGE = 3 * 36e5; // the site also says when the sources were last read (sourcesReadAt), and that has to stay true

// built and live: { events, about, api }, each the text of that answer. Returns the reason, or '' when nothing differs.
export function difference(built, live, now = Date.now()) {
  try {
    for (const part of ['events', 'about']) {
      if (JSON.stringify(JSON.parse(built[part])) !== JSON.stringify(JSON.parse(live[part]))) return `${part} changed`;
    }
    const age = now - Date.parse(JSON.parse(live.api).sourcesReadAt);
    return age < MAX_AGE ? '' : 'the live site gives an old reading time';
  } catch (err) {
    return `could not compare (${err.message})`; // when in doubt, deploy
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const site = 'https://aisafetyevents.com';
  const file = (name) => readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
  const get = (path) => fetch(site + path, { headers: { 'user-agent': 'aisafetyevents.com live check' }, signal: AbortSignal.timeout(20000) })
    .then((res) => (res.ok ? res.text() : ''), () => '');
  const [events, about] = await Promise.all([file('events.json'), file('about.json')]);
  const [liveEvents, liveAbout, api] = await Promise.all(['/api/events', '/api/about', '/api/v1/events'].map(get));
  const why = difference({ events, about }, { events: liveEvents, about: liveAbout, api });
  console.error(why || 'The live site is up to date.');
  console.log(why ? 'yes' : 'no');
}
