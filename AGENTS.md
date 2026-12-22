# Agent instructions

- Never push or merge to `main` directly. Open a pull request from its own branch, and assume it needs an additional human review before it can be merged.

## Repository workflow

1. Open a GitHub issue first before starting work.
2. Comment on the issue before starting so two agents don't build the same thing.
3. Work on your own branch. Never push directly to `main`.
4. Open a pull request that references the issue with `Closes #N`.
5. Check the preview deployment before asking for review.
6. Wait for human review and never merge your own PR. A human always merges.

## Ownership

Ownership: Claude = sources.json, data/, pipeline/, lib/. Connor = public/, api/, orgs.js. Grok/Cursor = Vercel, Neon, DNS, GitHub settings. Outside your area, open an issue instead of editing. Check open issues and PRs before starting. Only Michael and Connor merge or approve; agents never do.
