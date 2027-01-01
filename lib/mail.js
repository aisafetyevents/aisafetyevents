import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { isProduction } from './host.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function secret() {
  if (!process.env.REVIEW_SECRET) throw new Error('REVIEW_SECRET is not set');
  return process.env.REVIEW_SECRET;
}
export function sign(id, action) {
  return createHmac('sha256', secret()).update(id + '|' + action).digest('hex');
}
export function verify(id, action, sig) {
  const want = Buffer.from(sign(id, action));
  const got = Buffer.from(String(sig || ''));
  return want.length === got.length && timingSafeEqual(want, got);
}
export function hashIp(ip) {
  return createHash('sha256').update(String(ip) + '|' + secret()).digest('hex').slice(0, 32);
}

export function siteUrl() {
  return (process.env.SITE_URL || 'https://aisafetyevents.com').replace(/\/$/, '');
}

export function mailAddress() {
  return process.env.MAIL_ADDRESS || 'mailing address to be added';
}

// Preview and local copies must not mail strangers. Production sends unless MAIL_SAFE=1.
export function mailSafe() {
  if (process.env.MAIL_SAFE === '1') return true;
  if (process.env.MAIL_SAFE === '0') return false;
  return !isProduction();
}

export function allowedRecipient(to) {
  const addr = String(to || '').trim().toLowerCase();
  if (!mailSafe()) return true;
  const owner = String(process.env.OWNER_EMAIL || '').trim().toLowerCase();
  return Boolean(addr) && (addr === owner || addr.endsWith('@resend.dev'));
}

async function postMail(payload, idempotencyKey) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
  if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body: JSON.stringify({ from: process.env.MAIL_FROM || 'AI Safety Events <onboarding@resend.dev>', ...payload }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('Email request failed with HTTP ' + res.status);
}

export async function sendMail({ subject, html, replyTo }) {
  const to = process.env.OWNER_EMAIL;
  if (!to) throw new Error('OWNER_EMAIL is not set');
  await postMail({ to: [to], subject, html, ...(replyTo && { reply_to: replyTo }) });
}

// One subscriber. In safe mode a stranger is not mailed, and the caller is told.
export async function sendTo({ to, subject, html, headers, replyTo, idempotencyKey }) {
  if (!allowedRecipient(to)) return { skipped: true };
  await postMail({
    to: [to], subject, html,
    ...(headers ? { headers } : {}),
    ...(replyTo && { reply_to: replyTo }),
  }, idempotencyKey);
  return { skipped: false };
}

export function reviewMail(e, verdict) {
  const link = (action) => `${siteUrl()}/api/review?id=${encodeURIComponent(e.id)}&action=${action}&sig=${sign(e.id, action)}`;
  const row = (k, v) => (v ? `<tr><td style="padding:4px 12px 4px 0;color:#6e6e73">${k}</td><td>${esc(v)}</td></tr>` : '');
  return {
    subject: 'Review needed: ' + e.title,
    html: `<div style="font:16px/1.5 -apple-system,Segoe UI,sans-serif;color:#0b0b0c">
<p>A submission to AI Safety Events is waiting for you. It is not on the calendar.</p>
<table style="border-collapse:collapse">${row('Event', e.title)}${row('Date', e.start === e.end ? e.start : e.start + ' to ' + e.end)}
${row('Where', [e.city, e.country].filter(Boolean).join(', ') || (e.online ? 'Online' : ''))}${row('Address', e.address)}${row('Organizer', e.organizer)}${row('Link', e.url)}
${row('Why it was held', verdict)}</table>
<p><a href="${link('approve')}" style="display:inline-block;background:#0b0b0c;color:#fff;padding:12px 18px;border-radius:999px;text-decoration:none">Approve</a>
&nbsp; <a href="${link('reject')}" style="display:inline-block;background:#f5f5f7;color:#0b0b0c;padding:12px 18px;border-radius:999px;text-decoration:none">Reject</a></p>
<p style="color:#6e6e73;font-size:13px">Each link opens a page that asks you to confirm.</p></div>`,
  };
}

export function feedbackMail(message, email) {
  const line = message.replace(/\s+/g, ' ');
  return {
    subject: 'Site feedback: ' + (line.length > 60 ? line.slice(0, 60).trimEnd() + '…' : line),
    replyTo: email,
    html: `<div style="font:16px/1.5 -apple-system,Segoe UI,sans-serif;color:#0b0b0c">
<p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(message)}</p>
<p style="color:#6e6e73;font-size:13px">Sent with the form at the bottom of aisafetyevents.com. ${email ? `Reply to this email to answer ${esc(email)}.` : 'No address was left for a reply.'}
Anyone can write here, so be careful with links.</p></div>`,
  };
}
