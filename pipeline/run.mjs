// Ingestion run: collect -> extract + relevance -> normalize -> dedupe -> write -> log.
// One broken source never stops the run. Usage: node pipeline/run.mjs [--dry]
import { readFile } from 'node:fs/promises';
import { normalize, findDuplicate, freeId, corrections, eventPage, lookAlikes, isCancelled, uncancelled } from '../lib/normalize.js';
import { collapseDuplicates, findShiftedDuplicate } from '../lib/dedupe.js';
import { listFrom, listRejected, insertEvent, fillMissing, correctEvent, setStatus, logRun } from '../lib/db.js';
import { loadSource, extract, closeBrowser } from './extract.mjs';

const dry = process.argv.includes('--dry');
const mode = process.env.INGEST_MODE === 'review' ? 'review' : 'auto'; // auto = publish, review = pending queue
const minConfidence = Number(process.env.MIN_CONFIDENCE || 0.6);
const today = new Date().toISOString().slice(0, 10);

const cfg = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
const stats = { at: new Date().toISOString(), mode, dry, sources: cfg.sources.length, candidates: 0, added: 0, updated: 0, pending: 0, filtered: 0, duplicates: 0, skipped: 0, corrected: 0, removed: 0, failedSources: [], emptySources: [], addedTitles: [] };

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

for (const src of cfg.sources) {
  try {
    const content = await loadSource(src);
    const raw = await extract(src, content, today);
    stats.candidates += raw.length;
    if (!raw.length) stats.emptySources.push(src.name);
    const pages = (content.refs ? [...content.refs.values()] : raw)
      .flatMap((r) => [...new Set([eventPage(r.url), eventPage(r.idUrl)])]).filter(Boolean);
    let kept = 0;
    for (const r of raw) {
      if (src.kind === 'render' && src.tz) {
        r.zoned = true;
        r.titleDays = raw.filter((x) => x.title === r.title).map((x) => x.start);
      }
      const e = normalize({ ...r, source: src.name }, { base: src.url });
      if (!e || e.end < today) { stats.skipped++; continue; }
      if (r.relevant !== true || !(Number(r.confidence) >= minConfidence)) { stats.filtered++; continue; }
      const page = eventPage(e.url);
      const onePage = Boolean(page) && pages.filter((p) => p === page).length === 1;
      const { fixes, drop } = corrections(e, r, existing, pages);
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
      let dup = findDuplicate(uncancelled(e), existing, r.idUrl) || findShiftedDuplicate(uncancelled(e), existing);
      // One page in a feed is one event, so a row with that page and another date is the same event, not a new one.
      if (!dup && onePage && r.utcDay && (dup = existing.find((x) => [page, eventPage(r.idUrl)].filter(Boolean).includes(eventPage(x.url)))) && r.tz !== 'UTC') {
        console.log(`  date ${dup.id} is on ${dup.start} ${dup.time || ''}, the feed says ${e.start} ${e.time}: please check`);
      }
      if (!dup && findDuplicate(e, rejected, r.idUrl)) {
        console.log(`  skip ${e.start} ${e.title}: rejected earlier`);
        stats.skipped++;
        continue;
      }
      if (dry || !dup) for (const x of lookAlikes(e, existing)) {
        if (x !== dup && x.status === 'published') console.log(`  look ${x.id} (${x.start} ${x.time || 'no time'}, ${x.source}, ${x.url}) may also be ${e.start} ${e.title}`);
      }
      if (dup) {
        stats.duplicates++;
        if (dry && dup.status === 'published') console.log(`  same ${e.start} ${e.time || 'no time'} ${e.title} = ${dup.id} (${dup.start}, ${dup.source}, ${dup.url})`);
        if (!dry && dup.id && (await fillMissing(dup.id, e))) stats.updated++;
        continue;
      }
      if (isCancelled(e.title)) { stats.skipped++; continue; } // never listed, so nothing to cancel
      const status = mode === 'review' ? 'pending' : 'published';
      e.id = freeId(e, [...existing, ...rejected]);
      if (!dry && !(await insertEvent(e, status))) { stats.duplicates++; continue; }
      existing.push({ ...e, status });
      kept++;
      console.log(`  new  ${e.start} ${e.time || 'no time'} | ${e.title} | ${[e.city, e.country].filter(Boolean).join(', ') || 'online'} | ${e.url}`);
      if (status === 'pending') stats.pending++; else stats.added++;
      if (stats.addedTitles.length < 100) stats.addedTitles.push(`${e.start} ${e.title}`);
    }
    console.log(`ok   ${src.name}: ${raw.length} found, ${kept} new${content.note ? ` (${content.note})` : ''}`);
  } catch (err) {
    stats.failedSources.push({ name: src.name, reason: String(err.message || err).slice(0, 200) });
    console.log(`FAIL ${src.name}: ${err.message}`);
  }
}

await closeBrowser();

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
console.log('\nRun summary\n' + JSON.stringify(stats, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Ingestion run\n\n| added | pending | updated | filtered | duplicates | skipped | corrected | removed | failed sources |\n|---|---|---|---|---|---|---|---|---|\n| ${stats.added} | ${stats.pending} | ${stats.updated} | ${stats.filtered} | ${stats.duplicates} | ${stats.skipped} | ${stats.corrected} | ${stats.removed} | ${stats.failedSources.length} |\n\n${stats.failedSources.map((f) => `- ${f.name}: ${f.reason}`).join('\n')}\n\nFound nothing: ${stats.emptySources.join(', ') || 'none'}\n`);
}
