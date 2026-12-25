# Agent instructions

Repository: dsh-memory
Maintainer: Michael Gasperini (Mikesoft)

Memory is an unofficial DeepSeek Harness plugin that keeps a small curated notebook of durable notes
across sessions. It has a Host half (tool, prompt context, owner-only routes) and a Client half
(Memory page, sidebar icon, locale dictionaries).

## Layout

- `index.js` - Host entry: `memory` tool registration, dynamic prompt context and authenticated routes.
- `lib/` - JSON-backed store, validation, search, prompt injection and the raw tool definition.
- `client.js` - Memory page, sidebar icon and the eight locale dictionaries.
- `scripts/check.mjs` - manifest, documentation and registration checks.
- `tests/` - `node:test` suite; new behavior needs a test.
- `cordis.patch.yml` - bundle patch with the default configuration.
- `.github/workflows/` - CI and trusted publishing; do not weaken checks or permissions.

## Commands

```sh
node scripts/check.mjs
node --test
```

`npm run validate` runs both. Requires Node.js 24; there are no dependencies to install.

## Constraints

- Keep changes focused; no drive-by refactors and no runtime dependencies.
- No embeddings, vector databases, external services, network requests or telemetry.
- The tool instructions ask the agent to save sparingly; keep that behavior and its tests intact.
- Public documentation, comments and commit messages are in English (US).
- Never commit real memory contents, credentials or private session data; tests use synthetic notes.
- Update `CHANGELOG.md` for user-facing changes. Releases are tag-driven; do not create tags or
  publish packages.
- Run the checks above before proposing a change.
