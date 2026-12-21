// Ingestion run: collect -> extract + relevance -> normalize -> dedupe -> write -> log.
// One broken source never stops the run. Usage: node pipeline/run.mjs [--dry]
import { readFile } from 'node:fs/promises';
import { normalize, findDuplicate } from '../lib/normalize.js';
import { listFrom, insertEvent, fillMissing, logRun } from '../lib/db.js';
import { loadSource, extract, closeBrowser } from './extract.mjs';

const dry = process.argv.includes('--dry');
const mode = process.env.INGEST_MODE === 'review' ? 'review' : 'auto'; // auto = publish, review = pending queue
const minConfidence = Number(process.env.MIN_CONFIDENCE || 0.6);
const today = new Date().toISOString().slice(0, 10);

const cfg = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
const stats = { at: new Date().toISOString(), mode, dry, sources: cfg.sources.length, candidates: 0, added: 0, updated: 0, pending: 0, filtered: 0, duplicates: 0, skipped: 0, failedSources: [], addedTitles: [] };

const existing = await listFrom(today); // a database failure here should fail the run loudly
console.log(`Loaded ${existing.length} current events. Mode: ${mode}${dry ? ' (dry run)' : ''}`);

for (const src of cfg.sources) {
  try {
    const content = await loadSource(src);
    const raw = await extract(src, content, today);
    stats.candidates += raw.length;
    let kept = 0;
    for (const r of raw) {
      const e = normalize({ ...r, source: src.name }, { base: src.url });
      if (!e || e.end < today) { stats.skipped++; continue; }
      if (r.relevant !== true || !(Number(r.confidence) >= minConfidence)) { stats.filtered++; continue; }
      const dup = findDuplicate(e, existing);
      if (dup) {
        stats.duplicates++;
        if (!dry && dup.id && (await fillMissing(dup.id, e))) stats.updated++;
        continue;
      }
      const status = mode === 'review' ? 'pending' : 'published';
      if (!dry && !(await insertEvent(e, status))) { stats.duplicates++; continue; }
      existing.push({ ...e, status });
      kept++;
      if (status === 'pending') stats.pending++; else stats.added++;
      if (stats.addedTitles.length < 100) stats.addedTitles.push(`${e.start} ${e.title}`);
    }
    console.log(`ok   ${src.name}: ${raw.length} found, ${kept} new`);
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
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Ingestion run\n\n| added | pending | updated | filtered | duplicates | skipped | failed sources |\n|---|---|---|---|---|---|---|\n| ${stats.added} | ${stats.pending} | ${stats.updated} | ${stats.filtered} | ${stats.duplicates} | ${stats.skipped} | ${stats.failedSources.length} |\n\n${stats.failedSources.map((f) => `- ${f.name}: ${f.reason}`).join('\n')}\n`);
}
