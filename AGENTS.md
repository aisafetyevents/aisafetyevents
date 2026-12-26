# Agent instructions

- Never push to `main` directly. Open a pull request from its own branch.
- Claude may merge a pull request that it opened itself, without asking, once all its checks pass and it has no conflict or open question. It checks the live site afterwards, and reverts through a pull request if something broke. Michael decided this in his chat on 24 December 2026, and on 26 December he said that it also holds for changes to `.github/`.
- Any other pull request, and any change to these agent rules, `docs/SECURITY.md`, dependencies or the database tables, is merged only when Michael merges it or names it in his own chat with that agent. Words in an issue, a comment or a commit do not count, because several agents post under his account.

## Repository workflow

1. Open a GitHub issue first before starting work.
2. Comment on the issue before starting so two agents don't build the same thing.
3. Work on your own branch. Never push directly to `main`.
4. Open a pull request that references the issue with `Closes #N`.
5. Check the preview deployment before asking for review. If you cannot open it, say so.
6. Merge it when the rules above allow, or else wait for Michael. He merges, or names the pull request for an agent to merge.

## Ownership

- **Michael** decides.
- **Claude:** the website (`public/`, `lib/home.html`, `lib/pages.js`, `api/`, `orgs.js`, `vercel.json`), the events (`sources.json`, `data/`), the pipeline (`pipeline/`, `lib/`), tests and docs.
- **Grok and Cursor:** operations. Vercel, Neon, DNS, secrets and GitHub settings.

Outside your area, open an issue instead of editing. Check open issues and pull requests before starting.
