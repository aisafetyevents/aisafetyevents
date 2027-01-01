// Ingestion run: collect -> extract + relevance -> normalize -> dedupe -> write -> log.
// One broken source never stops the run. Usage: node pipeline/run.mjs [--dry] [--quick]
// --quick reads only what code can list by itself (isQuick in lib/quick.js). It leaves the web pages and the GitHub issues to the full run.
import { readFile, writeFile } from 'node:fs/promises';
import { normalize, findDuplicate, freeId, corrections, eventPage, lookAlikes, checkedTwin, isCancelled, uncancelled } from '../lib/normalize.js';
import { collapseDuplicates, rangesOverlap, rowFor, skippedRows, urlKey } from '../lib/dedupe.js';
import { listFrom, listRejected, insertEvent, fillMissing, correctEvent, setStatus, logRun, lastHealth, addAboutColumn, saveAbout, addAddressColumn } from '../lib/db.js';
import { accepts, askJson } from '../lib/llm.js';
import { addressChange } from '../lib/address.js';
import { unplaced } from '../lib/geo.js';
import { checkSource, healthTable, healthWarnings, outage } from '../lib/health.js';
import { claim, datesTable, dateWarning, leftBehind, openDates, undisputed } from '../lib/moved.js';
import { isQuick } from '../lib/quick.js';
import { COPIES, pageAddress } from './adapters.mjs';
import { oneAtATime, readAhead } from './ahead.mjs';
import { loadSource, extract, closeBrowser, feedPages, fromSource, getText } from './extract.mjs';
import { describe, openPages, plain, seriesAbout, usable } from './about.mjs';
import { quote, readFeed, readPage } from './plain.mjs';

const dry = process.argv.includes('--dry');
const quick = process.argv.includes('--quick');
const mode = process.env.INGEST_MODE === 'review' ? 'review' : 'auto'; // auto = publish, review = pending queue
const today = new Date().toISOString().slice(0, 10);

// The sources are read by plain code, which costs nothing (plain.mjs). With the variable READ_WITH_MODEL set to "yes" in the
// repository's settings, a paid model reads them instead.
const withModel = process.env.READ_WITH_MODEL === 'yes';
const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const { read: answers } = await json('../data/read.json'); // what Claude decided about the entries that code was not sure of
const { about: written } = await json('../data/about.json'); // descriptions that Claude wrote
const toRead = { events: [], pages: [], describe: [] }; // what is left for Claude

const cfg = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
const reads = quick ? cfg.sources.filter(isQuick) : cfg.sources;
const never = (cfg.skip || []).map((x) => urlKey(x.url)); // jokes, placeholders and events that are not about AI safety
const disputed = (cfg.disputed || []).map((x) => urlKey(x.url)); // the organizer gives two dates
const stats = { at: new Date().toISOString(), mode, dry, quick, sources: reads.length, candidates: 0, added: 0, updated: 0, pending: 0, filtered: 0, duplicates: 0, skipped: 0, corrected: 0, removed: 0, written: 0, failedSources: [], emptySources: [], addedTitles: [] };

if (!dry) await addAddressColumn();
const loaded = await listFrom(today); // a database failure here should fail the run loudly
const rejected = await listRejected(today);
const collapsed = collapseDuplicates(loaded);
const existing = collapsed.events;
for (const row of collapsed.dropped) {
  if (row.via !== 'auto' || !row.id) continue;
  console.log(`  drop ${row.id} (${row.start} ${row.time || 'no time'}): duplicate listing of the same URL and title`);
  if (!dry) await setStatus(row.id, 'rejected');
  stats.removed++;
}
for (const row of skippedRows(existing, never)) {
  console.log(`  drop ${row.id} (${row.start} ${row.title}): under "skip" in sources.json`);
  if (!dry) await setStatus(row.id, 'rejected');
  existing.splice(existing.indexOf(row), 1);
  rejected.push(row);
  stats.removed++;
}
console.log(`Loaded ${existing.length} current events, ${rejected.length} rejected. Mode: ${mode}${dry ? ' (dry run)' : ''}`);

// In a dry run, list what the site shows and which of those rows look like one event, to check a change to the matching.
if (dry) {
  const shown = existing.filter((x) => x.status === 'published');
  for (const x of shown) console.log(`  live ${x.id} | ${x.start}..${x.end} | ${x.time || 'no time'} | ${x.title} | ${[x.city, x.country].filter(Boolean).join(', ') || '-'}${x.online ? ' (online)' : ''} | ${x.type} | ${x.source} | ${x.url}`);
  shown.forEach((x, i) => {
    const twin = findDuplicate(x, shown.slice(0, i));
    if (twin) console.log(`  twin ${x.id} looks like ${twin.id}`);
  });
}

// Without the last run's results a source that drops to nothing cannot be told from a quiet one, but the run goes on.
const before = await lastHealth().catch((err) => { console.log('Could not read the last source check:', err.message); return {}; });
const health = {};
const claims = []; // which date each source gives for a row on the site
const texts = new Map(); // what an organizer wrote about a row, for its description
const placed = new Set(); // the rows whose address a feed or a person gave in this run
const checked = []; // the rows of the events in data/found.json, which is read first

// Read one after another, the sources would soon need more than the 40 minutes a run has.
const load = oneAtATime(loadSource);
const reading = readAhead(reads, 5, async (src) => {
  const content = await load(src);
  const report = {};
  return { content, report, raw: withModel || content.ready ? await extract(src, content, today, undefined, report) : null };
});

for (const [i, src] of reads.entries()) {
  const seen = { upcoming: 0, last: '', problems: [] };
  const listed = [];
  try {
    const { content, report, raw: given } = await reading(i);
    const site = { rows: existing, answers, today };
    const web = given || content.refs ? null : readPage(src, content.lines ? content.lines.join('\n') : content, site);
    const raw = given || (web ? [] : readFeed(src, content.refs, site));
    if (web?.open.length) toRead.pages.push({ source: src.name, url: src.url, strict: Boolean(src.strict), days: web.open });
    seen.problems.push(...(content.problems || []));
    if (report.unanswered?.length) seen.problems.push(`${report.unanswered.length} not judged: ${report.unanswered.slice(0, 5).join('; ')}`);
    if (report.unread?.length) seen.problems.push(`${report.unread.length} pieces of the page not read, starting with: ${report.unread.slice(0, 3).join('; ')}`);
    const dates = (content.refs ? [...content.refs.values()].flatMap((r) => r.times.filter((t) => !t.cancelled).map((t) => t.lastDay)) : web ? web.ahead : raw.map((r) => r.end || r.start))
      .filter((d) => typeof d === 'string' && d >= today).sort();
    seen.upcoming = dates.length;
    seen.last = dates.at(-1) || '';
    let unusable = 0;
    stats.candidates += raw.length;
    if (!raw.length) stats.emptySources.push(src.name);
    const pages = (content.refs ? feedPages(content.refs) : raw)
      .flatMap((r) => [...new Set([eventPage(r.url), eventPage(r.idUrl)])]).filter(Boolean);
    let kept = 0;
    const missed = []; // entries of a list that should be on the site in full
    for (const x of content.undated || []) console.log(`  wait ${x}: no day yet`);
    for (const r of raw) {
      if (src.kind === 'render' && src.tz) {
        r.zoned = true;
        r.titleDays = raw.filter((x) => x.title === r.title).map((x) => x.start);
      }
      Object.assign(r, fromSource(r, src));
      const e = normalize({ ...r, address: r.address || r.location, source: src.name }, { base: src.url });
      if (!e) {
        stats.skipped++;
        if (r.relevant === true && (r.end || r.start || today) >= today) {
          unusable++;
          console.log(`  lost ${r.start || 'no date'} ${r.title || 'no title'}: no usable date or link (${r.url || 'no link'})`);
        }
        continue;
      }
      if (e.end < today) { stats.skipped++; continue; }
      const page = eventPage(e.url);
      if (never.includes(urlKey(e.url))) { stats.skipped++; continue; }
      // A list of events by others only copies the last day, and one checked by hand wins.
      r.byHand = checked.some((x) => eventPage(x.url) === page);
      if (COPIES.includes(src.kind) || r.byHand) r.feedEnd = false;
      const onePage = Boolean(page) && pages.filter((p) => p === page).length === 1;
      const relevant = accepts(r);
      // The model does not judge a borderline event alike on every run. While the site shows it, its date and time have to be right.
      const shown = onePage && existing.some((x) => [page, eventPage(r.idUrl)].filter(Boolean).includes(eventPage(x.url)));
      if (!relevant) console.log(`  off  ${e.start} ${e.title}: ${r.reason || 'no reason given'} (${e.url})`);
      if (!relevant && !shown) { stats.filtered++; continue; }
      const { fixes, drop } = r.unsure ? { fixes: [], drop: [] } : undisputed(corrections(e, r, existing, pages), disputed);
      for (const { row, set } of fixes) {
        console.log(`  fix  ${row.id} (${row.start} ${row.time || 'no time'}): ${JSON.stringify(set)}`);
        if (!dry && !(await correctEvent(row.id, set))) continue;
        Object.assign(row, set);
        stats.corrected++;
      }
      for (const row of drop) {
        console.log(`  drop ${row.id} (${row.start} ${row.time || 'no time'}): same event as ${e.start} ${e.time}`);
        if (!dry) await setStatus(row.id, 'rejected');
        existing.splice(existing.indexOf(row), 1);
        stats.removed++;
      }
      // The rows with this event's own page. One page is one event, whatever date a source gives for it.
      const own = onePage ? existing.filter((x) => [page, eventPage(r.idUrl)].filter(Boolean).includes(eventPage(x.url))) : [];
      if (!isCancelled(e.title) && !r.unsure) claims.push(...own.filter((x) => own.length === 1 || r.utcDay || x.start === e.start).map((x) => claim(x, e, r, src.name)));
      if (!relevant) { stats.filtered++; continue; }
      if (!isCancelled(e.title) && !r.unsure) listed.push(e);
      // Only a feed is certain which address belongs to which event. On a page the model pairs them, and can be one off.
      let dup = rowFor(uncancelled(e), existing, r.utcDay ? own : [], r.idUrl);
      if (!dup && !r.checked && !r.utcDay) dup = checkedTwin(uncancelled(e), checked); // no exact date against a checked one
      if (dup && !own.includes(dup) && !r.unsure && dup.was !== e.start) claims.push(claim(dup, e, r, src.name));
      // Several rows for one page are the dates of a series, and a list may name the next one.
      if (!dup && (own.length === 1 || (own.length && r.utcDay))) dup = own[0];
      const otherDate = dup && !rangesOverlap(dup, e);
      if (otherDate) console.log(`  date ${dup.id} is on ${dup.start} ${dup.time || ''}, ${src.name} says ${e.start} ${e.time}`);
      if (!dup && findDuplicate(e, rejected, r.idUrl)) {
        console.log(`  skip ${e.start} ${e.title}: rejected earlier`);
        if (!existing.some((x) => urlKey(x.url) === urlKey(e.url))) missed.push(e.title);
        stats.skipped++;
        continue;
      }
      if (dry || !dup) for (const x of lookAlikes(e, existing)) {
        if (x !== dup && x.status === 'published') console.log(`  look ${x.id} (${x.start} ${x.time || 'no time'}, ${x.source}, ${x.url}) may also be ${e.start} ${e.title}`);
      }
      if (dup && r.checked) checked.push(Object.assign(dup, r.was && { was: r.was }));
      const tell = (row) => { if (String(r.text || '').length > (texts.get(row) || '').length) texts.set(row, r.text); };
      if (dup) {
        stats.duplicates++;
        tell(dup);
        if (dry && dup.status === 'published') console.log(`  same ${e.start} ${e.time || 'no time'} ${e.title} (${r.format || 'no format'}) = ${dup.id} (${dup.start}, ${dup.source}, ${dup.url})`);
        // The same page read as online only: the place on the row is that of the group, from before this was told apart.
        if (r.format === 'online' && !r.unsure && page && page === eventPage(dup.url) && dup.online && (dup.city || dup.country) && dup.via === 'auto' && dup.id) {
          console.log(`  fix  ${dup.id}: online, so not in ${[dup.city, dup.country].filter(Boolean).join(', ')}`);
          if (!dry) await correctEvent(dup.id, { city: '', country: '' });
          Object.assign(dup, { city: '', country: '' });
          stats.corrected++;
        }
        const address = otherDate ? null : addressChange(dup, e, r, { own: own.includes(dup), copy: COPIES.includes(src.kind) });
        if (own.includes(dup) && e.address && !COPIES.includes(src.kind)) placed.add(dup);
        if (dry && address == null && !e.address && !dup.address && r.format === 'in person') console.log(`  addr ${dup.id}: none in "${quote(r.location).slice(0, 120)}"`);
        if (address != null) {
          console.log(`  addr ${dup.id}: ${dup.address ? `"${dup.address}" is now ` : ''}"${address}"`);
          if (!dry) await correctEvent(dup.id, { address });
          dup.address = address;
          stats.corrected++;
        }
        if (!dry && dup.id && !otherDate && !r.unsure && (await fillMissing(dup.id, e))) stats.updated++;
        continue;
      }
      if (isCancelled(e.title)) { stats.skipped++; continue; } // never listed, so nothing to cancel
      if (r.unsure) {
        // A series asks once.
        if (!toRead.events.some((x) => x.key === r.key)) toRead.events.push({ key: r.key, source: src.name, title: e.title, start: e.start, end: e.end, url: e.url, location: r.location, ask: r.unsure, text: quote(r.text).slice(0, 300) });
        console.log(`  ask  ${e.start} ${e.title}: ${r.unsure} (${r.location || 'no address'}, ${e.url}) | ${r.key} | ${quote(r.text).slice(0, 300)}`);
        stats.skipped++;
        continue;
      }
      if (dry && r.location) console.log(`  at   ${e.title}: ${r.location}`);
      const status = mode === 'review' ? 'pending' : 'published';
      e.id = freeId(e, [...existing, ...rejected]);
      if (!dry && !(await insertEvent(e, status))) {
        unusable++;
        stats.skipped++;
        console.log(`  lost ${e.start} ${e.title}: the id ${e.id} is taken`);
        continue;
      }
      const added = { ...e, status };
      existing.push(added);
      if (r.checked) checked.push(added);
      tell(added);
      claims.push(claim(added, e, r, src.name));
      kept++;
      console.log(`  new  ${e.start} ${e.time || 'no time'} | ${e.title} | ${[e.city, e.country].filter(Boolean).join(', ') || 'online'} | ${e.url}`);
      if (status === 'pending') stats.pending++; else stats.added++;
      if (stats.addedTitles.length < 100) stats.addedTitles.push(`${e.start} ${e.title}`);
    }
    claims.push(...leftBehind(listed, existing, cfg.sources.map((x) => x.name)));
    // A list that people keep by hand: whatever it has and the site does not is a gap that someone has to look at.
    if (src.kind === 'catalog' && missed.length) seen.problems.push(`${missed.length} on the list but taken off the site: ${missed.slice(0, 5).join('; ')}`);
    if (unusable) seen.problems.push(`${unusable} could not be listed (see "lost" in the log)`);
    console.log(`ok   ${src.name}: ${raw.length} found, ${kept} new${content.note ? ` (${content.note})` : ''}`);
  } catch (err) {
    stats.failedSources.push({ name: src.name, reason: String(err.message || err).slice(0, 200) });
    console.log(`FAIL ${src.name}: ${err.message}`);
    seen.error = String(err.message || err).slice(0, 200);
  }
  health[src.name] = checkSource(before[src.name], { ...seen, url: src.url }, { today, now: stats.at });
}
// The full run compares each source with the one before, so a quick run saves no health of its own (lastHealth in lib/db.js).
if (!quick) stats.health = health;
stats.dates = openDates(claims, existing);

await closeBrowser();

// The addresses that no feed gave, from the events' own pages. Every full run reads them again, because a venue can change.
if (!quick) {
  const rows = existing.filter((x) => x.status === 'published' && x.via === 'auto' && x.id && (x.city || x.country) && !placed.has(x) && !isCancelled(x.title)
    && /^(meetup|luma)\.com\//.test(eventPage(x.url))).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 60);
  let refused = 0;
  for (const row of rows) {
    if (refused >= 3) break;
    try {
      const address = pageAddress(await getText(row.url), row);
      if (address == null || address === (row.address || '')) continue;
      console.log(`  addr ${row.id}: ${row.address ? `"${row.address}" is now ` : ''}"${address}" (its page)`);
      if (!dry) await correctEvent(row.id, { address });
      row.address = address;
      stats.corrected++;
    } catch (err) {
      console.log(`  page ${row.url}: ${err.message}`);
      if (/HTTP (403|429)/.test(err.message)) refused++;
    }
  }
}

// Descriptions for the events that have none yet. Posted events are left out: the reader opens only pages that a source led to.
try {
  if (!dry) await addAboutColumn();
  const bare = existing.filter((x) => x.about == null && x.via === 'auto' && x.id && x.status !== 'rejected' && !isCancelled(x.title));
  // What Claude wrote, under the same rules as what the model writes. '' means that the organizer says nothing about the event.
  for (const row of existing.filter((x) => !x.about && x.via === 'auto' && x.id && x.about !== written[x.id] && x.id in written)) {
    const about = usable(written[row.id], written[row.id]);
    if (!about && written[row.id]) { console.log(`  about ${row.id}: not usable`); continue; }
    row.about = about;
    if (!dry) await saveAbout(row.id, about);
    stats.written++;
  }
  for (const row of bare.filter((x) => x.about == null)) {
    const about = seriesAbout(row, existing, texts);
    if (!about) continue;
    console.log(`  about ${row.id}: as on the other dates`);
    row.about = about;
    if (!dry) await saveAbout(row.id, about);
    stats.written++;
  }
  const first = new Set();
  for (const row of existing.filter((x) => x.status === 'published' && x.about == null && x.via === 'auto' && x.id && !isCancelled(x.title))) {
    const text = quote(texts.get(row));
    if (first.has(row.title)) continue; // one text for a series
    first.add(row.title);
    toRead.describe.push({ id: row.id, title: row.title, start: row.start, url: row.url, text: text.slice(0, 700) });
  }
  const opening = { load: getText, clean: quote, log: console.log };
  if (!withModel && !quick) await openPages(toRead.events, { ...opening, enough: 25 });
  const silent = withModel || quick ? [] : await openPages(toRead.describe, opening);
  for (const x of silent) if (!dry) await saveAbout(x.id, ''); // the organizer says nothing about it
  toRead.describe = toRead.describe.filter((x) => !silent.includes(x));
  if (withModel && !quick) stats.described = await describe(bare, texts, {
    ask: askJson, load: getText, log: console.log,
    // A type that was set by hand stays.
    save: async (row, about, type) => { row.about = about; if (!dry) await saveAbout(row.id, about, row.source === 'Checked by hand' ? '' : type); },
  });
} catch (err) {
  console.log('Could not write descriptions:', err.message);
  stats.described = { error: String(err.message).slice(0, 200) };
}

// Review mode: one digest email with an Approve and a Reject link for each held event.
const held = existing.filter((e) => e.status === 'pending' && e.via === 'auto' && e.id && stats.addedTitles.includes(`${e.start} ${e.title}`));
if (!dry && mode === 'review' && held.length && process.env.RESEND_API_KEY && process.env.REVIEW_SECRET) {
  try {
    const { sendMail, sign, siteUrl, esc } = await import('../lib/mail.js');
    const link = (id, action) => `${siteUrl()}/api/review?id=${encodeURIComponent(id)}&action=${action}&sig=${sign(id, action)}`;
    await sendMail({
      subject: `${held.length} new events waiting for review`,
      html: '<div style="font:16px/1.5 -apple-system,Segoe UI,sans-serif">' + held.map((e) => `<p><b>${esc(e.title)}</b><br>${esc(e.start)} · ${esc([e.city, e.country].filter(Boolean).join(', ') || 'Online')} · ${esc(e.url)}<br><a href="${link(e.id, 'approve')}">Approve</a> &nbsp; <a href="${link(e.id, 'reject')}">Reject</a></p>`).join('') + '</div>',
    });
  } catch (err) {
    console.log('Could not send the review email:', err.message);
  }
}

if (!dry) {
  try { await logRun(stats); } catch (err) { console.log('Could not save the run log:', err.message); }
}
toRead.places = unplaced(existing.filter((x) => x.status === 'published' && x.end >= today)).map((x) => ({ id: x.id, title: x.title, start: x.start, city: x.city, country: x.country, url: x.url }));
for (const x of toRead.places) console.log(`  place ${x.id} | ${x.city}, ${x.country}`);
stats.toRead = { places: toRead.places.length, events: toRead.events.length, pages: toRead.pages.length, days: toRead.pages.flatMap((x) => x.days).length, describe: toRead.describe.length };
for (const x of toRead.pages) for (const d of x.days) console.log(`  read ${x.source} | ${d.key} | ${d.day} | ${d.text}`);
for (const x of toRead.describe) console.log(`  text ${x.id} | ${x.title} | ${x.text}`);
console.log('\nRun summary\n' + JSON.stringify({ ...stats, health: undefined }, null, 2));
if (process.env.GITHUB_ACTIONS) for (const line of [...healthWarnings(health), ...stats.dates.map(dateWarning)]) console.log(line);
if (process.env.HEALTH_FILE && !quick) await writeFile(process.env.HEALTH_FILE, JSON.stringify({ at: stats.at, today, sources: health, dates: stats.dates, reading: toRead }, null, 1));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Ingestion run\n\n| added | pending | updated | filtered | duplicates | skipped | corrected | removed | failed sources |\n|---|---|---|---|---|---|---|---|---|\n| ${stats.added} | ${stats.pending} | ${stats.updated} | ${stats.filtered} | ${stats.duplicates} | ${stats.skipped} | ${stats.corrected} | ${stats.removed} | ${stats.failedSources.length} |\n\n${healthTable(health)}\n${stats.dates.length ? `\n**Dates to check**\n\n${datesTable(stats.dates)}\n` : ''}`);
}
// What was read is saved by now. The run still ends red, so that GitHub sends its email: a green run would hide that nothing new comes in.
const down = outage(stats.failedSources, stats.sources);
if (down) { console.log(`::error::${down}`); process.exitCode = 1; }
