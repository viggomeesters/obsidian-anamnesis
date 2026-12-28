# Agent notes

- Obsidian plugin in TypeScript, bundled with esbuild into `main.js` (not tracked). No runtime packages.
- The one check: `./scripts/check.sh` (shared `check-obsidian.sh`: manifest, versions, build, `node --test`, official lint). The pre-push hook runs it too. GitHub Actions is not used for now.
- Domain rules live in `src/model.ts`, `metrics.ts`, `series.ts`, `trackers.ts`, `records.ts`, `insights.ts` and `brief.ts`, free of Obsidian, and are tested in `test/`. Vault access is only in `src/store.ts`.
- Records are found by `category`, never by folder. The format is in `docs/data-format.md`; change both together. A record the plugin writes gives 0 findings with `bvault check`.
- Unknown stays unknown: never invent a date, an end or a value. A partial date is kept as it is.
- Insights are counted facts with their numbers. No diagnosis, no advice, no cause.
- Headache Diary's records are read, never written.
- No network access. An import opens only files recognized by name and columns, never account files.
- Never commit real health data. `node scripts/make-fixtures.mjs <vault>` writes an invented family.
- Work goes Issue → branch → pull request with a green local check → merge. Releases follow `RELEASING.md`.
