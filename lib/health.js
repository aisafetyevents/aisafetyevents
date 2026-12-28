// How each source in sources.json is doing, worked out from this run and the one before. The run stores the result, so
// a calendar that broke or emptied is reported once it happens, and not found by chance months later.
//
// state   broken   could not be read: HTTP error, a browser check, or an answer that is not a calendar
//         dropped  readable, but the events it had are gone although their dates have not passed
//         partial  read, but something in it was not (see problems)
//         quiet    readable, and nothing is coming up
//         ok       has events coming up
// since   the first day of that state. runs: how many runs in a row it has lasted.
// had     for a dropped or broken source: how many events the last good run found, and until which day.

export function checkSource(before, { url, upcoming = 0, last = '', error = '', problems = [] }, { today, now }) {
  const good = before?.state === 'broken' || before?.state === 'dropped' ? before.had : before && { upcoming: before.upcoming, last: before.last };
  const expected = good && good.last > today ? good : undefined;
  let state = upcoming ? 'ok' : 'quiet';
  if (!upcoming && expected) state = 'dropped';
  if (problems.length && state !== 'dropped') state = 'partial';
  if (error) state = 'broken';
  const same = before?.state === state;
  return {
    state, url, upcoming, last,
    since: same ? before.since : now.slice(0, 10),
    runs: same ? before.runs + 1 : 1,
    ...(error && { error }),
    ...(problems.length && { problems }),
    ...((state === 'dropped' || state === 'broken') && good && { had: good }),
  };
}

const ORDER = ['broken', 'dropped', 'partial'];
export const flagged = (health) => Object.entries(health).filter(([, h]) => ORDER.includes(h.state))
  .sort(([, a], [, b]) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.runs - a.runs);

export function why(h) {
  const had = h.had?.upcoming ? `had ${h.had.upcoming} coming up until ${h.had.last}` : '';
  return [h.error, ...(h.problems || []), had].filter(Boolean).join('. ');
}

// A line shown at the top of the run on GitHub.
export const warning = (title, text) => `::warning title=${title.replace(/%/g, '%25').replace(/[\r\n]/g, ' ').replace(/:/g, '%3A').replace(/,/g, '%2C')}::${text.replace(/%/g, '%25').replace(/[\r\n]+/g, ' ')}`;
export const healthWarnings = (health) => flagged(health).map(([name, h]) => warning(`${name}: ${h.state}`, why(h) || h.state));

export const cell = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[|[\]]/g, '\\$&').replace(/</g, '&lt;').replace(/@/g, '@\u200b');

export function healthTable(health) {
  const list = flagged(health);
  const names = (state) => Object.entries(health).filter(([, h]) => h.state === state);
  const rows = list.map(([name, h]) => `| ${h.state} | [${cell(name)}](${h.url}) | ${h.since} (${h.runs}) | ${cell(why(h))} |`);
  const quiet = names('quiet').map(([name, h]) => `${cell(name)} (${h.since})`);
  return [
    `**Sources:** ${names('ok').length} with events, ${quiet.length} quiet, ${list.length} to look at`,
    ...(rows.length ? ['', '| state | source | since (runs) | what happened |', '|---|---|---|---|', ...rows] : []),
    ...(quiet.length ? ['', '<details><summary>Quiet: readable, with nothing coming up</summary>', '', quiet.join(', '), '', '</details>'] : []),
  ].join('\n');
}

// Why a run counts as failed, or ''. One broken page is normal. A quarter of the sources at once is not: then the model account
// is empty, or the network is down. lastRead() in lib/db.js uses the same limit.
export function outage(failed, sources) {
  if (failed.length * 4 < sources) return '';
  const count = {};
  for (const { reason } of failed) count[reason] = (count[reason] || 0) + 1;
  const [reason, n] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || ['no sources', 0];
  return `${failed.length} of ${sources} sources could not be read. ${n} times: ${reason}`;
}
