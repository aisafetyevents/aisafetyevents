// Subscribers and the record of mail already sent. The first signup makes the tables, as feedback does.
import { raw, sql } from './db.js';

const TABLES = `
create table if not exists subscribers (
  id text primary key,
  email text not null unique,
  status text not null default 'pending',
  place text not null,
  place_label text not null default '',
  radius_km int,
  types text[] not null default '{}',
  online text not null default 'region',
  frequency text not null default 'both',
  source text not null default 'site',
  ip_hash text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  last_digest_at timestamptz,
  last_alert_at timestamptz
);
create table if not exists alert_sent (
  subscriber_id text not null,
  event_id text not null,
  kind text not null,
  at timestamptz not null default now(),
  primary key (subscriber_id, event_id, kind)
);
create table if not exists blast_log (
  at timestamptz not null default now(),
  event_id text,
  n int not null default 0
);`;

let ready = false;
export async function ensureAlertTables() {
  if (ready) return;
  for (const statement of TABLES.split(';').map((s) => s.trim()).filter(Boolean)) await raw(statement);
  ready = true;
}

const missing = (err) => err && (err.code === '42P01' || /does not exist/i.test(err.message || ''));

async function withTables(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!missing(err)) throw err;
    await ensureAlertTables();
    return fn();
  }
}

const row = (r) => r && {
  ...r,
  types: r.types || [],
  radius_km: r.radius_km == null ? null : Number(r.radius_km),
};

export async function recentSignups(ipHash) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`select count(*)::int as n from subscribers where ip_hash = ${ipHash} and created_at > now() - interval '1 hour'`;
    return rows[0].n;
  });
}

export async function upsertPending(sub) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`
      insert into subscribers (id, email, status, place, place_label, radius_km, types, online, frequency, source, ip_hash)
      values (${sub.id}, ${sub.email}, 'pending', ${sub.place}, ${sub.label}, ${sub.radiusKm}, ${sub.types}, ${sub.online}, ${sub.frequency}, ${sub.source}, ${sub.ipHash})
      on conflict (email) do update set
        status = case when subscribers.status = 'active' then 'active' else 'pending' end,
        place = excluded.place, place_label = excluded.place_label, radius_km = excluded.radius_km,
        types = excluded.types, online = excluded.online, frequency = excluded.frequency,
        source = excluded.source, ip_hash = excluded.ip_hash,
        unsubscribed_at = null
      returning id, email, status, place, place_label, radius_km, types, online, frequency, source`;
    return row(rows[0]);
  });
}

export async function getSubscriber(id) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`select id, email, status, place, place_label, radius_km, types, online, frequency, source,
      confirmed_at, last_digest_at, last_alert_at from subscribers where id = ${id}`;
    return row(rows[0] || null);
  });
}

export async function confirmSubscriber(id) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`update subscribers set status = 'active', confirmed_at = coalesce(confirmed_at, now()), unsubscribed_at = null
      where id = ${id} and status <> 'unsubscribed' returning id, email, status, place, place_label, radius_km, types, online, frequency`;
    return row(rows[0] || null);
  });
}

export async function savePrefs(id, prefs) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`update subscribers set place = ${prefs.place}, place_label = ${prefs.label}, radius_km = ${prefs.radiusKm},
      types = ${prefs.types}, online = ${prefs.online}, frequency = ${prefs.frequency}
      where id = ${id} and status = 'active'
      returning id, email, status, place, place_label, radius_km, types, online, frequency`;
    return row(rows[0] || null);
  });
}

export async function unsubscribe(id) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`update subscribers set status = 'unsubscribed', unsubscribed_at = now()
      where id = ${id} returning id, email, status`;
    return row(rows[0] || null);
  });
}

export async function activeSubscribers() {
  return withTables(async () => {
    const q = sql();
    const rows = await q`select id, email, status, place, place_label, radius_km, types, online, frequency, last_digest_at, last_alert_at
      from subscribers where status = 'active'`;
    return rows.map(row);
  });
}

export async function markSent(subscriberId, eventIds, kind) {
  if (!eventIds.length) return;
  return withTables(async () => {
    const q = sql();
    for (const eventId of eventIds) {
      await q`insert into alert_sent (subscriber_id, event_id, kind) values (${subscriberId}, ${eventId}, ${kind}) on conflict do nothing`;
    }
  });
}

export async function alreadySent(subscriberId, kind) {
  return withTables(async () => {
    const q = sql();
    const rows = await q`select event_id from alert_sent where subscriber_id = ${subscriberId} and kind = ${kind}`;
    return new Set(rows.map((r) => r.event_id));
  });
}

export async function touchAlert(id, field) {
  return withTables(async () => {
    const q = sql();
    if (field === 'digest') await q`update subscribers set last_digest_at = now() where id = ${id}`;
    else await q`update subscribers set last_alert_at = now() where id = ${id}`;
  });
}

export async function blastsToday() {
  return withTables(async () => {
    const q = sql();
    const rows = await q`select count(*)::int as n from blast_log where at > now() - interval '1 day'`;
    return rows[0].n;
  });
}

export async function logBlast(eventId, n) {
  return withTables(async () => {
    const q = sql();
    await q`insert into blast_log (event_id, n) values (${eventId || null}, ${n})`;
  });
}
