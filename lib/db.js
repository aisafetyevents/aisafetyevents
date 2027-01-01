import { neon } from '@neondatabase/serverless';

let client;
export function sql() {
  if (!client) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    client = neon(process.env.DATABASE_URL);
  }
  return client;
}

// Run a plain SQL string (used for the schema); works across driver versions.
export function raw(text) {
  const q = sql();
  return typeof q.query === 'function' ? q.query(text) : q(text);
}

const COLS = `id, title, to_char(start_date,'YYYY-MM-DD') as start, to_char(end_date,'YYYY-MM-DD') as "end",
  duration, city, country, address, online, type, organizer, cost, to_char(apply_by,'YYYY-MM-DD') as "applyBy",
  url, about, time_text as time, source, via, status, dedupe_key as "dedupeKey", added_at as "addedAt", updated_at as "updatedAt"`;

const NO_COLUMN = '42703';
// Reads events. The column "address" is new (December 2026). The first run or post after that makes it (addAddressColumn), and until
// then the site works without it.
async function select(where, values = []) {
  const q = sql();
  const ask = (cols) => { const text = `select ${cols} from events where ${where}`; return q.query ? q.query(text, values) : q(text, values); };
  try {
    return await ask(COLS);
  } catch (err) {
    if (err.code !== NO_COLUMN) throw err;
    return ask(COLS.replace(' address,', " '' as address,"));
  }
}

export const addAddressColumn = () => raw("alter table events add column if not exists address text not null default ''");
export const addAboutColumn = () => raw('alter table events add column if not exists about text');

// '' says that the organizer's text has nothing to describe, null that nobody has looked yet.
export async function saveAbout(id, about, type = '') {
  const q = sql();
  if (!about) return q`update events set about = '' where id = ${id} and via = 'auto'`;
  return q`update events set about = ${about}, type = coalesce(nullif(${type}, ''), type), updated_at = now() where id = ${id} and via = 'auto'`;
}

export const listPublished = () => select("status = 'published' and end_date >= current_date - 45 order by start_date, title");

export const listFrom = (date) => select("status <> 'rejected' and end_date >= $1 order by start_date", [date]);

// Events someone turned down. The pipeline must not add them again under a slightly different title.
export const listRejected = (date) => select("status = 'rejected' and end_date >= $1 order by start_date", [date]);

export async function getEvent(id) {
  const rows = await select('id = $1', [id]);
  return rows[0] || null;
}

// Returns true if a row was inserted, false if that id already existed.
export async function insertEvent(e, status, ipHash = null) {
  try {
    return await insert(e, status, ipHash);
  } catch (err) {
    if (err.code !== NO_COLUMN) throw err;
    await addAddressColumn();
    return insert(e, status, ipHash);
  }
}
async function insert(e, status, ipHash) {
  const q = sql();
  const rows = await q`
    insert into events (id, title, start_date, end_date, duration, city, country, address, online, type, organizer, cost,
      apply_by, url, time_text, source, via, status, dedupe_key, ip_hash)
    values (${e.id}, ${e.title}, ${e.start}, ${e.end}, ${e.duration}, ${e.city}, ${e.country}, ${e.address || ''}, ${e.online}, ${e.type},
      ${e.organizer}, ${e.cost}, ${e.applyBy || null}, ${e.url}, ${e.time}, ${e.source}, ${e.via}, ${status},
      ${e.dedupeKey}, ${ipHash})
    on conflict (id) do nothing
    returning id`;
  return rows.length > 0;
}

export async function setStatus(id, status) {
  const q = sql();
  const rows = await q`update events set status = ${status}, updated_at = now() where id = ${id} returning id`;
  return rows.length > 0;
}

// Fill in details an earlier source lacked; never overwrite what is already there. An online event has no place to fill in,
// unless this source says that people can also come.
export async function fillMissing(id, e) {
  const q = sql();
  const rows = await q`
    update events set
      time_text = coalesce(nullif(time_text, ''), ${e.time}),
      city = case when online and not ${e.online}::boolean then city else coalesce(nullif(city, ''), ${e.city}) end,
      country = case when online and not ${e.online}::boolean then country else coalesce(nullif(country, ''), ${e.country}) end,
      organizer = coalesce(nullif(organizer, ''), ${e.organizer}),
      updated_at = now()
    where id = ${id} and via = 'auto'
      and ((coalesce(time_text, '') = '' and ${e.time} <> '') or (not (online and not ${e.online}::boolean) and ((coalesce(city, '') = '' and ${e.city} <> '')
        or (coalesce(country, '') = '' and ${e.country} <> ''))) or (coalesce(organizer, '') = '' and ${e.organizer} <> ''))
    returning id`;
  return rows.length > 0;
}

// Correct a row the pipeline added earlier. Only the given fields change; events people posted are left alone.
export async function correctEvent(id, { title = null, start = null, end = null, time = null, url = null, city = null, country = null, online = null, address = null }) {
  const q = sql();
  const rows = await q`
    update events set title = coalesce(${title}, title), start_date = coalesce(${start}::date, start_date),
      end_date = coalesce(${end}::date, end_date), time_text = coalesce(${time}, time_text), url = coalesce(${url}, url),
      city = coalesce(${city}, city), country = coalesce(${country}, country), online = coalesce(${online}::boolean, online),
      address = coalesce(${address}, address), updated_at = now()
    where id = ${id} and via = 'auto'
    returning id`;
  return rows.length > 0;
}

export async function recentFromIp(ipHash) {
  const q = sql();
  const rows = await q`select count(*)::int as n from events where ip_hash = ${ipHash} and added_at > now() - interval '1 hour'`;
  return rows[0].n;
}

// Counts one feedback message, and answers false when this connection (5 an hour) or everyone together (50 a day) sent too many.
// Only the hash and the time are kept, for a day. The first message makes the table, so nobody has to run the setup for it.
export async function countFeedback(ipHash, q = sql()) {
  const count = async () => {
    await q`delete from feedback_log where at < now() - interval '1 day'`;
    return q`insert into feedback_log (ip_hash) select ${ipHash}
      where (select count(*) from feedback_log where ip_hash = ${ipHash} and at > now() - interval '1 hour') < 5
        and (select count(*) from feedback_log) < 50
      returning at`;
  };
  try {
    return (await count()).length > 0;
  } catch (err) {
    if (err.code !== '42P01') throw err; // the table does not exist yet
    await q`create table if not exists feedback_log (ip_hash text not null, at timestamptz not null default now())`;
    return (await count()).length > 0;
  }
}

// How each source did in the last run that kept track of it, for lib/health.js.
export async function lastHealth() {
  const q = sql();
  const rows = await q`select stats->'health' as health from runs where stats->'health' is not null order by at desc limit 1`;
  return rows[0]?.health || {};
}

// When the sources were last read, and how many of them answered: { at, sources, failed }.
export async function lastRead() {
  const q = sql();
  const rows = await q`select at, (stats->>'sources')::int as sources, jsonb_array_length(coalesce(stats->'failedSources', '[]'::jsonb)) as failed
    from runs where jsonb_array_length(coalesce(stats->'failedSources', '[]'::jsonb)) * 4 < coalesce((stats->>'sources')::int, 1)
    order by at desc limit 1`; // a run in which a quarter of the sources failed read nothing new for them: see outage()
  return rows[0] || null;
}

export async function logRun(stats) {
  const q = sql();
  await q`insert into runs (stats) values (${JSON.stringify(stats)}::jsonb)`;
}
