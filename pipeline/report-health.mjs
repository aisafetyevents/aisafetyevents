// Writes the source health of a run into one GitHub issue. Editing an issue notifies nobody, so a comment is added only
// when a source is newly in trouble for a second run in a row. The issue closes itself when every source is fine.
// Dates that the run could not settle go into a second issue, "Dates to check", with a comment for each new one.
// Usage: node pipeline/report-health.mjs source-health.json
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { flagged, healthTable, why } from '../lib/health.js';
import { datesList, datesTable, unreported } from '../lib/moved.js';
import { closeIssue, comment, findIssue, saveIssue } from './github.mjs';

const NAME = 'source-health';

export async function report({ at, sources }, github = { closeIssue, comment, findIssue, saveIssue }) {
  const list = flagged(sources);
  const issue = await github.findIssue(NAME);
  if (!list.length) {
    if (issue) await github.closeIssue(issue);
    return 'every source is fine';
  }
  const body = `Written by the ingest on ${at.slice(0, 16).replace('T', ' ')} UTC. Edits here are overwritten by the next run.\n\n${healthTable(sources)}\n
**What to do**

- *broken*: open the address. If the calendar moved, correct its line in \`sources.json\`. If the group is gone, remove the line.
- *dropped*: the events it had are gone before their dates. Check whether the group uses a new calendar.
- *partial*: some events were not read. The last column says which.`;
  const saved = await github.saveIssue(issue, { name: NAME, title: 'Source health', body });
  const fresh = list.filter(([, h]) => h.runs === 2 && h.state !== 'partial');
  if (fresh.length) await github.comment(saved, fresh.map(([name, h]) => `- **${name.replace(/@/g, '@\u200b')}** is ${h.state}: ${why(h).replace(/@/g, '@\u200b')}`).join('\n'));
  return `${list.length} to look at, ${fresh.length} new`;
}

export async function reportDates({ at, dates = [] }, github = { closeIssue, comment, findIssue, saveIssue }) {
  const issue = await github.findIssue('dates-to-check');
  if (!dates.length) {
    if (issue) await github.closeIssue(issue);
    return 'none';
  }
  const fresh = unreported(dates, issue?.body);
  const body = `Written by the ingest on ${at.slice(0, 16).replace('T', ' ')} UTC. Edits here are overwritten by the next run.

A source gives another date than the site, and the run cannot prove which one is right.

${datesTable(dates)}

**What to do:** open the event. The organizer's page decides. If it is unclear, ask the organizer. A date you have checked goes into \`data/found.json\`, and the next run corrects the site.`;
  const saved = await github.saveIssue(issue, { name: 'dates-to-check', title: 'Dates to check', body });
  if (issue && fresh.length) await github.comment(saved, datesList(fresh)); // a new issue notifies by itself
  return `${dates.length} to look at, ${fresh.length} new`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const run = JSON.parse(await readFile(process.argv[2], 'utf8'));
  console.log('Source health:', await report(run));
  console.log('Dates to check:', await reportDates(run));
}
