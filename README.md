# Memory: DeepSeek Harness plugin

[![CI](https://github.com/TheStreamCode/dsh-memory/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TheStreamCode/dsh-memory/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@thestreamcode/dsh-memory)](https://www.npmjs.com/package/@thestreamcode/dsh-memory)
[![License: MIT](https://img.shields.io/badge/license-MIT-4d6bfe.svg)](LICENSE)

![Memory cover: a pixel-art whale with glowing memory nodes across its flank](assets/cover.webp)

**Memory is an unofficial DeepSeek Harness plugin for a small, curated memory that survives between sessions.** It adds one `memory` tool, a bounded block of relevant notes as dynamic prompt context, and a minimal **Memory** page in the sidebar.

It is deliberately not a transcript archive. Use session search for transcripts; use Memory for the handful of durable things worth carrying into every future conversation: preferences, confirmed facts, decisions and lessons.

## Install

### From npm (recommended)

1. Open **Plugins** in the DSH sidebar.
2. Choose **Add plugin**.
3. Enter the package name and start the installation:

   ```text
   @thestreamcode/dsh-memory
   ```

4. Keep the installed bundle switched on. No dependencies, API keys or extra configuration are needed.

The npm install is the updatable distribution. Opening **Plugins > Memory** checks the registry for newer compatible versions; the bundle page has a **Versions** section with **Check again** and **Update**. Update replaces the installed version in place. This is an on-demand registry check, not a background auto-install. pnpm's configured release-age policy can delay a just-published version; it becomes available when that window passes.

### From source

For local development, pick this folder from disk in **Add plugin**. Local-folder installs are not updatable through the **Versions** section. There is no build step or runtime dependency. For a `web` profile the same npm package can be installed with `dsh plugin --profile web add @thestreamcode/dsh-memory`.

## Quick start

1. Open **Memory** in the sidebar and choose **Add note**. Pick **Global** or **Workspace**, select one or more workspaces, and save a short note.
2. Ask the agent to remember a preference, fact, decision or lesson. The `memory` tool saves it in the current workspace, or globally when there is no workspace.
3. Start a later conversation. Global notes and notes targeting that workspace are recalled automatically within the configured prompt budget.
4. Use the search box on the Memory page, or ask the agent to search, to find a note that did not fit the prompt budget.

## Features

- Four tool actions: `search`, `remember`, `update` and `forget`, with notes typed as `preference`, `fact`, `decision` or `lesson`.
- Automatic recall through the `memory:long-term` dynamic prompt context, capped at 1,500 characters per snapshot and marked as untrusted data.
- A Memory page with text filter, character count, provenance, inline edit, scope moves and delete confirmation.
- Workspace notes follow DSH `0.4` workspace ids and environment directories, including multi-folder and shared-directory workspaces.
- Notes can target several workspaces at once; duplicates are detected per exact target set.
- Interface text and dates follow the DSH interface language for the eight shipped locales.
- One human-readable JSON file with atomic writes, serialized saves, corrupt-file quarantine and automatic migration of unambiguous path-scoped notes.
- Freshness policy: at the per-scope cap, newer notes replace the least recently updated ones.
- No runtime dependencies, no telemetry and no network requests.

## Requirements and compatibility

- DeepSeek Harness `0.4.0-rc.1` (0.4.x); the package declares `engines.dsh: "^0.4.0-rc.1"`.
- Node.js 24 or newer, as declared by `engines.node`; there are no runtime dependencies.
- Verified in DSH `0.4.0-rc.1` Web on Windows 11. Other hosts and platforms have not been verified.
- The DSH workspace registry is optional; without it, path notes fall back to the effective working directory. No credentials are needed; the active model provider receives recalled notes in the prompt.

## Configuration

The `dsh-memory` row in your profile's `cordis.patch.yml` (or `$DSH_HOME/cordis.patch.yml`) accepts:

| Setting | Default | Meaning |
| --- | --- | --- |
| `maxEntriesPerScope` | `30` | Maximum notes per scope: global notes, or one exact workspace target set. At the cap, adding a note replaces the least recently updated note in that scope. |
| `maxTextChars` | `400` | Maximum characters for one normalized note. |
| `maxInjectedChars` | `1500` | Character cap for the Memory block in a prompt snapshot, header included. Set to `0` to contribute an empty context while keeping the registration. |
| `injectMemories` | `true` | Set to `false` to keep the tool and page without automatic recall. |

A later patch replaces the row's whole `config`, so restate every key. `maxEntriesPerScope` accepts integers from 1 to 500, `maxTextChars` from 50 to 2000 and `maxInjectedChars` from 0 to 8000; other values fall back to the default. There is no settings page for these values.

Freshness governs what stays. When a scope is full, adding a note overwrites the oldest-updated notes in that scope and the tool reports what it replaced; an explicit move into a full destination scope is rejected instead of evicting its notes. Updating a note refreshes its `updatedAt`.

### Interface language

The Memory page follows the DSH interface language for headings, labels, buttons, confirmations, counters, announcements and errors. Dictionaries cover English, Chinese, Japanese, Spanish, French, German, Russian and Portuguese, and English is the fallback for anything untranslated. Dates use the active DSH locale and the browser time zone.

## Privacy and security

Notes live in `$DSH_HOME/storages/dsh-memory.json`. The plugin makes no external request and adds no telemetry. Recalled notes reach the active model as user-role prompt context, so never save credentials, API keys or other secrets. Text is normalized to NFC before storage. The Memory page and its routes accept the authenticated owner principal only; non-owner Peers receive 403. Deleting the plugin leaves the file on disk. See [SECURITY.md](SECURITY.md) for the full data boundary.

## Troubleshooting

- **A saved note is not recalled.** The 1,500-character budget may be full, `injectMemories` may be `false`, or the note may target another workspace. The context footer names hidden notes; reach them with `memory search`.
- **A legacy workspace note was not migrated.** A path shared by two workspaces or no longer registered cannot be mapped uniquely; the note stays readable by directory until edited.
- **An edited or forgotten note still appears in an old conversation.** DSH keeps earlier prompt-context snapshots in history until it compacts that conversation.
- **The store starts empty after an error.** A file that cannot be parsed or read is moved aside as `dsh-memory.json.corrupt-<timestamp>.json`; restore notes from that file.
- **The page shows 403.** The page is available to the authenticated owner only and must not be exposed without the DSH Web server.

Reference material on the tool, recall algorithm, page behaviour, storage format and limits is in [docs/REFERENCE.md](docs/REFERENCE.md).

## Development

Requires Node.js 24. There are no dependencies to install.

```sh
node scripts/check.mjs
node --test
```

`npm run validate` runs both. The checks cover the manifest, documentation and client registration. The tests cover persistence, duplicate and conflict handling, scoped access, workspace moves, multi-workspace notes, search, deterministic prompt context, owner-only routes, client rendering, locale parity and date formatting, using temporary directories and synthetic notes.

## Support

Usage questions belong in GitHub Discussions; defects belong in GitHub Issues. See [SUPPORT.md](SUPPORT.md) for the support scope.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for scope, development checks and the release process. Release history is in [CHANGELOG.md](CHANGELOG.md) and private vulnerability reporting is described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Michael Gasperini. This is an unofficial community plugin and is not affiliated with or endorsed by DeepSeek; see [TRADEMARKS.md](TRADEMARKS.md).

Maintained by Michael Gasperini (Mikesoft).
