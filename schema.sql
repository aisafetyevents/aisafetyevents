create table if not exists events (
  id text primary key,                         -- <start date>-<slug of title>
  title text not null,
  start_date date not null,
  end_date date not null,
  duration text not null default '',
  city text not null default '',
  country text not null default '',
  address text not null default '',            -- the exact place, when the organizer publishes it
  online boolean not null default false,
  type text not null default 'Other',
  organizer text not null default '',
  cost text not null default '',
  apply_by date,
  about text,                                  -- one or two sentences on what it is; '' = nothing to say, null = not looked at yet
  url text not null,                           -- source link, https only
  time_text text not null default '',          -- local time with zone, as text
  source text not null default '',
  via text not null default 'auto',            -- auto = pipeline, post = public form
  status text not null default 'published',    -- published | pending | rejected
  dedupe_key text not null,                    -- <start date>|<normalized title>
  ip_hash text,                                -- hashed, for rate limiting public posts
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table events add column if not exists about text;
alter table events add column if not exists address text not null default '';
create index if not exists events_status_start on events (status, start_date);
create index if not exists events_dedupe on events (dedupe_key);
create index if not exists events_ip on events (ip_hash, added_at);

create table if not exists runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  stats jsonb not null
);

-- When feedback was sent, for its limits. The messages are only emailed. lib/db.js makes this table too.
create table if not exists feedback_log (
  ip_hash text not null,
  at timestamptz not null default now()
);

-- How much the site is used: a number for each day and thing counted. lib/usage.js makes these tables too.
create table if not exists usage_daily (
  day date not null,
  what text not null,                          -- visit | page | from | feed | api | caller | report
  name text not null,
  n int not null,
  primary key (day, what, name)
);
-- Who was counted today, as a keyed hash of that day. Deleted once the day is over.
create table if not exists usage_seen (
  day date not null,
  hash text not null,
  primary key (day, hash)
);

-- People who asked for email about events near them. The first signup also makes these tables.
create table if not exists subscribers (
  id text primary key,
  email text not null unique,
  status text not null default 'pending',     -- pending | active | unsubscribed
  place text not null,
  place_label text not null default '',
  radius_km int,
  types text[] not null default '{}',
  online text not null default 'region',      -- none | region | all
  frequency text not null default 'both',     -- new | weekly | both
  source text not null default 'site',
  ip_hash text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  last_digest_at timestamptz,
  last_alert_at timestamptz
);
create index if not exists subscribers_status on subscribers (status);
create index if not exists subscribers_ip on subscribers (ip_hash, created_at);

-- Which event was already named in which kind of mail, so a run can try again.
create table if not exists alert_sent (
  subscriber_id text not null,
  event_id text not null,
  kind text not null,                         -- new | weekly | blast
  at timestamptz not null default now(),
  primary key (subscriber_id, event_id, kind)
);

-- Owner blasts, for the daily limit.
create table if not exists blast_log (
  at timestamptz not null default now(),
  event_id text,
  n int not null default 0
);
