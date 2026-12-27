// Events whose date on the site is not the date a source gives. The run corrects what it can prove (see corrections in
// lib/normalize.js). What is left is for a person: pipeline/report-health.mjs puts it into one GitHub issue.
import { rangesOverlap, titleKey, urlKey } from './dedupe.js';
import { cell, warning } from './health.js';
import { daysApart, eventPage, sameCity, sameCountry } from './normalize.js';

// What one source says about a row. exact: a calendar feed or a hand-checked event, and not a list that copied the date.
// A feed time whose zone nobody could tell may be a day off without being wrong.
export const claim = (row, e, raw, source) => ({
  row, start: e.start, end: e.end, time: e.time, source,
  exact: Boolean(raw.utcDay || raw.checked),
  slack: raw.utcDay && raw.tz === 'UTC' && !raw.tzKnown ? 1 : 0,
});

// Events under "disputed" in sources.json: the organizer's page and feed give different dates. Until the organizer answers,
// their rows are neither moved nor taken off, and the difference stays in the report.
export const undisputed = ({ fixes, drop }, disputed) => ({
  fixes: fixes.filter((f) => !(f.set.start && disputed.includes(urlKey(f.row.url)))),
  drop: drop.filter((x) => !disputed.includes(urlKey(x.url))),
});

// An event without a page of its own, such as one on the organizer's website, gets a second row when its date changes.
// The first row is then one that the same source no longer lists, under a title the source has once.
// read: the names of all sources. A row of a source that is not read any more, such as a starter event saved under an older
// name, has nobody else to confirm its date. With the same link it counts too.
export function leftBehind(listed, rows, read = null) {
  const same = (x, e) => x.source === e.source || Boolean(read && !read.includes(x.source) && urlKey(x.url) === urlKey(e.url));
  const keys = listed.map((e) => titleKey(e.title));
  return listed.flatMap((e, i) => (!keys[i] || eventPage(e.url) || keys.filter((k) => k === keys[i]).length > 1 ? []
    : rows.filter((x) => x.via === 'auto' && same(x, e) && !eventPage(x.url) && titleKey(x.title) === keys[i]
      && sameCity(x.city, e.city) && sameCountry(x.country, e.country) && !rangesOverlap(x, e))
      .map((x) => claim(x, e, {}, e.source))));
}

// The rows that need a look, once every source was read: [{ id, title, url, start, says: [{ start, time, source }] }].
// A list with an old date does not count against a date that the organizer's calendar confirms.
export function openDates(claims, rows) {
  const out = [];
  for (const row of rows) {
    const about = claims.filter((c) => c.row === row);
    const agrees = (c) => daysApart(c.start, row.start) <= c.slack;
    const confirmed = about.some((c) => c.exact && agrees(c));
    const says = about.filter((c) => !agrees(c) && !rangesOverlap(c, row) && (c.exact || !confirmed));
    if (says.length) out.push({ id: row.id, title: row.title, url: row.url, start: row.start, says: says.map(({ start, time, source }) => ({ start, time, source })) });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

const link = (url) => String(url).replace(/[()<>|\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
const saying = (s) => `${s.start}${s.time ? ` ${s.time}` : ''} (${s.source})`;

export const dateWarning = (d) => warning(`Date to check: ${d.title}`, `${d.start} on the site, but ${d.says.map(saying).join('; ')}`);

export const datesTable = (dates) => ['| event | on the site | what the source says |', '|---|---|---|',
  ...dates.map((d) => `| [${cell(d.title)}](${link(d.url)}) | ${d.start} | ${d.says.map((s) => cell(saying(s))).join('<br>')} ${d.says.map((s) => mark(d, s)).join('')} |`)].join('\n');

// Hidden in the issue, so that the next run knows which differences it has reported.
const mark = (d, s) => `<!-- ${d.id} ${s.start} -->`;
export const unreported = (dates, body) => dates.filter((d) => d.says.some((s) => !String(body || '').includes(mark(d, s))));

export const datesList = (dates) => dates.map((d) => `- **${cell(d.title)}** is on ${d.start}, but: ${d.says.map((s) => cell(saying(s))).join('; ')}`).join('\n');
