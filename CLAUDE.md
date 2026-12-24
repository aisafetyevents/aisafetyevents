@AGENTS.md

## Before you change something

- What to list, and how sure to be of it: `docs/PRODUCT.md`
- Anything a visitor sees: `docs/DESIGN.md`
- Forms, outside text, links, keys or the database: `docs/SECURITY.md`
- How the site and the pipeline work: `README.md`

If a change goes against one of these files, say so in the pull request. If a decision in them is out of date, change the file in the same pull request as the code.

## Before you ask for review

- `npm test`, always.
- `npm run check:phone` when `public/`, `lib/home.html`, `lib/pages.js`, `orgs.js`, `vercel.json` or what `/api/events` returns has changed. Look at the screenshots too: the check finds what is broken, not what is ugly.
- A dry run of "Ingest events" on your branch when the pipeline or `sources.json` has changed. Report its numbers in the pull request.
- Say what you did not check.
