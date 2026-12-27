// Opens every address of the page /action and keeps the ones that are gone in one GitHub issue, which closes itself.
// It sees that a page is missing, not that a campaign has ended: that takes a look at the page.
// Usage: node pipeline/check-actions.mjs (without GITHUB_TOKEN, or on a branch, it only prints)
import { pathToFileURL } from 'node:url';
import ACTIONS from '../actions.js';
import { closeIssue, findIssue, saveIssue } from './github.mjs';

const NAME = 'action-links';
const AGENT = 'aisafetyevents.com link check (+https://github.com/aisafetyevents/aisafetyevents)';
const open = (url) => fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(20000) });

// 'opens', 'gone' or 'unclear'. A site that refuses our reader (403, 429) may be fine for a person, so that is unclear.
export async function look(url, load = open, wait = 5000) {
  let state;
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, wait));
    try {
      const { ok, status } = await load(url);
      if (ok) return ['opens', `HTTP ${status}`];
      state = [status === 404 || status === 410 || status >= 500 ? 'gone' : 'unclear', `HTTP ${status}`];
    } catch (err) {
      state = ['gone', String(err.cause?.code || err.name)];
    }
  }
  return state;
}

export async function report(results, github = { closeIssue, findIssue, saveIssue }) {
  const gone = results.filter(([, [state]]) => state === 'gone');
  const issue = await github.findIssue(NAME);
  if (!gone.length) {
    if (issue) await github.closeIssue(issue);
    return;
  }
  const body = `Written by the daily check. Edits here are overwritten.\n
${gone.map(([a, [, why]]) => `- ${a.title}, ${a.by}: <${a.url}> (${why})`).join('\n')}\n
**What to do:** open the address. If the tool moved, correct its line in \`actions.js\`. If it is gone, remove the line.`;
  await github.saveIssue(issue, { name: NAME, title: 'Links on the Take action page that do not open', body });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const results = await Promise.all(ACTIONS.map(async (a) => [a, await look(a.url)]));
  for (const [a, [state, why]] of results) console.log(`${state} | ${why} | ${a.url}`);
  if (process.env.GITHUB_TOKEN && (process.env.GITHUB_REF_NAME || 'main') === 'main') await report(results);
}
