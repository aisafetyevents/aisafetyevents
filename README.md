# aisafetyevents.com

A calendar of AI safety events worldwide. Static page, three small API routes, a Postgres database, and an ingestion run on GitHub Actions.

## How it works

- `public/index.html`: the calendar. Loads events from `/api/events`.
- `api/events.js`: published events as JSON.
- `api/submit.js`: public posting, no account. Each post is screened by a small model. On-topic posts publish at once; anything else is held as `pending` and the owner gets an email with Approve and Reject links.
- `api/review.js`: the page those links open. It asks for confirmation before changing anything.
- `pipeline/run.mjs`: the ingestion run. For each source in `sources.json` it loads the page (rendering it in a browser where needed), has the model extract events and judge relevance, normalizes them, removes duplicates, writes new ones, and logs the counts to the `runs` table and the Actions run summary. A failing source is recorded and skipped.
- `sources.json`: the list of calendars. Add a line to add a source.
- `vercel.json`, `endorsements.js`, `lib/endorse.js`: org short links such as `aisafetyevents.com/stair`, and endorsements (see below).
- `schema.sql`, `scripts/setup.mjs`, `data/seed.json`: tables and starter events.

## Set up (all possible from a phone browser)

1. **Database.** Create a free Postgres database at neon.tech and copy its connection string.
2. **Host.** At vercel.com, import this repository (framework preset: Other). Add the environment variables from `.env.example`.
3. **GitHub secrets.** In this repository: Settings, Secrets and variables, Actions. Add `DATABASE_URL` and `ANTHROPIC_API_KEY`.
4. **Create tables and load events.** Actions tab, "Set up database", Run workflow.
5. **Domain.** In Vercel: Settings, Domains, add `aisafetyevents.com` and follow the DNS steps at your registrar.
6. **Email.** At resend.com, verify the domain and create an API key; set `RESEND_API_KEY`, `OWNER_EMAIL` and `MAIL_FROM` in Vercel.

## Running the pipeline

- It runs four times a day on its own (`.github/workflows/ingest.yml`).
- Run it by hand from the Actions tab: "Ingest events", Run workflow. Tick "Dry run" to see what it would add without writing.
- Review mode: add a repository variable `INGEST_MODE` with the value `review` and pipeline finds wait as `pending` instead of publishing.

## Org links and endorsements

- **Short links.** Every organization in the calendar's organization filter has a link: `aisafetyevents.com/stair`, `/pauseai`, `/controlai`, `/stop-ai` and so on (the name in lower case, spaces as dashes). It opens the normal calendar with that organization's filter on, as a list, so it suits QR codes and flyers. `vercel.json` sends any one-word path to the calendar page, which reads the organization from the address. A link no organization uses shows the full calendar with a note. Older `?org=STAIR` links keep working.
- **Endorsements.** An organization's link shows the events it hosts. To also show an event it endorses but does not host, add the event's id to `endorsements.js` under the organization's name and open a pull request. The event then appears under that organization's filter and link, labelled "Endorsed by …". Only add an endorsement the organization asked for.

## Tests

`npm test` covers normalization, organization grouping, endorsements and the short-link rule, deduplication, feed and page parsing, and the model-verdict handling (with a stand-in model). The scrapers themselves need the network and a model key, so their first real test is a dry run in Actions.
