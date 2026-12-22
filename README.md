# Memory: DeepSeek Harness plugin

[![CI](https://github.com/TheStreamCode/dsh-memory/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TheStreamCode/dsh-memory/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@thestreamcode/dsh-memory)](https://www.npmjs.com/package/@thestreamcode/dsh-memory)
[![License: MIT](https://img.shields.io/badge/license-MIT-4d6bfe.svg)](LICENSE)

![Memory cover: a pixel-art whale with glowing memory nodes across its flank](assets/cover.webp)

**Memory is an unofficial DeepSeek Harness plugin for a small, curated memory that survives between sessions.** It adds one `memory` tool, a bounded block of relevant notes as dynamic prompt context, and a minimal **Memory** page in the sidebar.

It is deliberately not a transcript archive. Use session search for transcripts; use Memory for the handful of durable things worth carrying into every future conversation: preferences, confirmed facts, decisions, and lessons.

## At a glance

| | |
| --- | --- |
| Package | `@thestreamcode/dsh-memory` 1.1.2 |
| Distribution | npm (`@thestreamcode/dsh-memory`), with GitHub and release tarball fallbacks |
| Type | DeepSeek Harness Host + Client plugin bundle |
| Verified with | DSH `0.3.0-rc.4` Desktop on Windows 11 |
| Runtime dependencies | None |
| Storage | Local JSON under `$DSH_HOME/storages/dsh-memory.json` |
| Automatic recall | Global notes plus notes targeting the current workspace in a dynamic prompt context, capped at 1,500 characters per snapshot |
| Saved notes | 30 per scope by default; newer notes replace the least recently updated ones |
| Interface languages | English, Chinese, Japanese, Spanish, French, German, Russian and Portuguese, following the DSH interface language |

## What the agent can do

The `memory` tool has four actions:

| Action | Arguments | Behaviour |
|---|---|---|
| `search` | `query`, optional `kind`, `scope`, `limit` | Keyword search over global notes and notes targeting the current workspace. Omit `query` to list recent notes. |
| `remember` | `text`, optional `kind` (`preference`, `fact`, `decision`, `lesson`), optional `scope` | Add one short, important note. The default scope is the session workspace, or global when there is none. The Memory page can attach a note to several workspaces. |
| `update` | `id`, new `text` and/or `kind` | Correct a note. |
| `forget` | `id` | Remove a note from the store and future prompt contexts. |

Memory is curated, not a log. The tool description tells the agent to save sparingly: only durable preferences, confirmed facts, decisions, and verified lessons that will matter in future sessions, never secrets or temporary state. Before saving, the agent searches for an existing note on the same topic and updates it instead of stacking another. An exact duplicate in the same scope (Global, or the same set of workspace targets) returns the existing note instead of adding a new one.

### Automatic recall and prompt safety

When `injectMemories` is on, the Host contributes a dynamic prompt context named `memory:long-term`. DSH materializes it as a sourced user-role snapshot, not as a system-prompt section, so note text does not receive system-instruction authority. The snapshot is built from:

- every global note, and
- every note that targets the session's working directory (when a note targets several workspaces, any one of them).

Notes from other workspaces are not included. The block is limited to `maxInjectedChars` characters (1500 by default), alternates between global and workspace notes, and names the note ids so the agent can update or forget them. Unchanged notes produce identical text; new notes appear from the next model step. The block marks notes as untrusted data rather than instructions, but no wording makes a language model immune to hostile text. Only save notes you would trust to appear in a prompt; this is a data boundary, not a sandbox.

If the next note in a scope does not fit the remaining budget, the injector skips it and tries older notes that do fit; it stops when no remaining note fits. A long note can therefore be omitted while shorter, older notes are still recalled, so a note missing from the block is not necessarily older than the notes shown. The block's header says this, and its `N more notes not shown` footer warns that the omitted notes may be newer; `memory search` reaches them.

DSH keeps earlier prompt-context snapshots in conversation history until it compacts that conversation. A changed snapshot is marked as replacing earlier versions, and the tool and page always use the current store, but a forgotten or edited note can remain in that conversation's history and summaries. This plugin cannot rewrite DSH conversation history. Without a workspace, only global notes are recalled; workspace notes are not included.

The context registration is required, so DSH's optional runtime-context suppression does not remove automatic recall. Set `injectMemories: false` to keep the tool and page without recall.

## Memory page

Open **Memory** from the sidebar. The page lists notes grouped by scope, with a text filter, a character count, and the note's kind and provenance (the session that saved it or the page). You can:

- add a note, global or scoped to one or more workspaces; the Workspaces checkbox list includes every workspace registered in DSH, so a workspace note can be created before that workspace has any notes;
- edit its text, kind, scope, or workspace targets inline, moving a note between Global and one or more workspaces; a move into a full destination scope is rejected instead of evicting its notes;
- delete a note after an inline confirmation.

The page talks only to the plugin's authenticated routes, which accept the owner principal only. Non-owner Peers of the Host receive 403 from those routes. `PATCH /api/dsh-memory/entries/:id` accepts `text`, `kind`, `scope` (`global` or `workspace`), `workspaces` (a non-empty array of valid paths), and the legacy single `workspace` string; moving a note to a workspace needs at least one path, and duplicate text in the destination scope or a full destination scope is rejected. Requests that send only `text` or `kind` keep their previous behaviour. Notes saved by the agent in a workspace show up there too. Workspace notes can be created from the page or by the agent while working in that workspace; a note targeting several workspaces appears once, grouped under all of its targets.

### Interface language

The page follows the DSH interface language (Settings > General > Language) for every visible string: headings, labels, buttons, confirmations, counters, empty states, announcements and error messages. Dictionaries cover the eight locales DSH ships (English, Chinese, Japanese, Spanish, French, German, Russian and Portuguese), and English is the fallback for anything untranslated.

Dates are formatted with the active DSH locale, so an English interface no longer shows an Italian month on a machine whose OS locale differs. The time zone comes from the browser, never from a hardcoded zone, and a missing or unusable locale falls back to the browser locale and then to English.

## Storage and privacy

Notes live in one human-readable file:

```text
$DSH_HOME/storages/dsh-memory.json
```

There is no database, telemetry, or external request. Every write is atomic: the new file is written to a temporary file and renamed into place, and the in-memory list changes only after the write succeeds. Writes are serialized within the Host process. If the file cannot be parsed, it is renamed to `dsh-memory.json.corrupt-<timestamp>.json` and memory starts empty rather than silently overwriting it.

Text is normalized before it is stored: Unicode NFC, lone surrogates replaced with U+FFFD, runs of whitespace collapsed to one space, and the ends trimmed. `maxTextChars` counts UTF-16 code units in the normalized text, the same unit the page's character counter and textarea limit use; `maxInjectedChars` counts the same unit over the assembled block. A UTF-8 BOM at the start of the stored JSON file is ignored.

The notes become part of the model prompt, so they are visible to the model provider just like the rest of the conversation. Never save credentials, API keys, or other secrets. The file stores only the text, kind, scope, timestamps, the workspace path or paths, and the id of the saving session or the `ui` origin. A workspace note stores its ordered, de-duplicated `workspaces` list and keeps the first target in the legacy `workspace` field; existing files with only `workspace` load without migration.

Deleting or disabling the plugin does not erase the file. Delete `dsh-memory.json` if you want to remove all notes. This plugin is designed for a single DSH desktop profile; two DSH processes sharing the same `$DSH_HOME` are not synchronized.

## Limits and trade-offs

| Setting | Default | Meaning |
|---|---|---|
| `maxEntriesPerScope` | `30` | Maximum global notes, and separately maximum notes for one workspace target set (the same one or more workspace paths). At the cap, adding a note overwrites the least recently updated notes in that scope; moving a note into a full destination scope is rejected. |
| `maxTextChars` | `400` | Maximum characters for one normalized note. |
| `maxInjectedChars` | `1500` | Character cap for the Memory block's contribution to a prompt-context snapshot, header included. DSH may wrap it with other runtime context. Set to `0` to always contribute an empty context while keeping the registration. |
| `injectMemories` | `true` | Set `false` to keep the tool and page but never add the prompt context. |

Set these values in the `dsh-memory` row of your profile's `cordis.patch.yml` (or the home-level `$DSH_HOME/cordis.patch.yml`). A later patch replaces the row's whole `config`, so restate every key:

```yaml
- id: dsh-memory
  config:
    maxEntriesPerScope: 30
    maxTextChars: 400
    maxInjectedChars: 1500
    injectMemories: true
```

`maxEntriesPerScope` accepts an integer from 1 to 500, `maxTextChars` from 50 to 2000, and `maxInjectedChars` from 0 to 8000. Values outside those ranges and non-integers fall back to the default for that setting. There is no settings page for these values.

Freshness governs what stays. When a scope is full, adding a note overwrites the oldest-updated notes in that scope and the tool reports what it replaced; an explicit move into a full destination scope is rejected instead of evicting its notes. For a workspace note the scope is its exact set of target workspaces, so a note targeting several workspaces counts as one note in that target set. The prompt fills its budget newest first, and search uses recency to break ties. Updating a note refreshes its `updatedAt`; use `update` to keep a note current and `forget` when it no longer applies. The store is not append-only: old notes are meant to be replaced by fresher, more relevant ones.

Search is keyword based, with accents folded, ids and workspace names searchable. It is not semantic: add distinctive words to notes you want to find later, and use `search` before saving if you are unsure. The injector is intentionally small so the prompt stays predictable. It walks notes newest first and keeps those that fit the cap, so a recent note can be skipped when it does not fit while an older, shorter one is included; use `memory search` to reach the omitted notes.

## Requirements and compatibility

- DeepSeek Harness `0.3.0-rc.4` (0.3.x); the package declares `engines.dsh: "^0.3.0-rc.4"`.
- Node.js 24 or newer, as declared by `engines.node`; there are no runtime dependencies.
- Verified in DSH Desktop on Windows 11. Other hosts and platforms have not been verified.
- No optional services or credentials are needed. The active model provider receives the notes as part of the prompt.

## Install

### From npm (recommended)

1. Open **Plugins** in the DSH sidebar.
2. Choose **Add plugin**.
3. Enter the package name and start the installation:

   ```text
   @thestreamcode/dsh-memory
   ```

4. Keep the installed bundle switched on. No dependencies, API keys or extra configuration are needed.

The npm install is the updatable distribution. Opening **Plugins > Memory** asks DSH to check the registry for newer compatible versions; the bundle page has a **Versions** section with **Check again** and **Update**. Update replaces the installed version in place, without a manual uninstall. DSH reports when a reload or restart is needed. This is an on-demand registry check, not a background auto-install. pnpm's configured release-age policy can delay a just-published version; it becomes available when that window passes.

### From source

For local development, pick this folder from disk in **Add plugin**. Local-folder installs are not updatable through the npm **Versions** section, so switch to the npm package for updates. There is no build step or runtime dependency. For a `web` profile the same npm package can be installed from a terminal with `dsh plugin --profile web add @thestreamcode/dsh-memory`.

## Development

Requires Node.js 24. There are no dependencies; scripts and tests ship in the npm package, so the same checks run from an unpacked release tarball.

```sh
node scripts/check.mjs
node --test
```

`npm run validate` runs both. The checks cover the manifest, docs and client registration. The tests cover store persistence, duplicate and conflict handling, scoped access, effective working-directory moves, moving notes between scopes and workspaces, notes targeting several workspaces, search and deterministic prompt context, the raw tool definition, owner-only HTTP routes, client rendering, locale dictionary parity and locale-aware date formatting, and the plugin's activation contract. They use temporary files and synthetic notes. The Host contract and the page were also checked against a live DSH desktop profile during development.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution scope and checks, [CHANGELOG.md](CHANGELOG.md) for release history and [SECURITY.md](SECURITY.md) for private vulnerability reports.

## Files

| File | Role |
|---|---|
| [`index.js`](index.js) | Host entry: tool, prompt context, owner-only authenticated routes |
| [`lib/store.js`](lib/store.js) | JSON-backed store, validation, search, prompt context |
| [`lib/tool.js`](lib/tool.js) | Raw DSH `memory` tool definition |
| [`client.js`](client.js) | Memory page, sidebar icon, and the eight locale dictionaries |
| [`cordis.patch.yml`](cordis.patch.yml) | Bundle patch with default configuration |
| [`locale/en.json`](locale/en.json) | Plugin page title and description |

## More DeepSeek Harness projects by TheStreamCode

Other unofficial projects from the same author:

- [Translator](https://github.com/TheStreamCode/dsh-translator) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-translator)): a Translator sidebar page that translates between 187 languages with the active chat model, streaming output and bounded rolling history.
- [Quick Search](https://github.com/TheStreamCode/dsh-search) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-search)): free-first web search with optional Exa, Tavily, Brave and Baidu Qianfan keys, keyless DuckDuckGo and Bing fallback, weather and scholar tools, and an API-key settings page.
- [Prompt Enhancer](https://github.com/TheStreamCode/dsh-prompt-enhancer) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-prompt-enhancer)): rewrites a composer draft with the chat model or a pinned model, using recent chat context, an editable system prompt and a sidebar page.
- [Pod](https://github.com/TheStreamCode/dsh-pod) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-pod)): a local crew of custom expert agents with direct chats, private memory, opt-in routines, Gaze 3D portraits, slash-command teams and native Agent Teams delegation.
- [Muse Code for DeepSeek Harness](https://github.com/TheStreamCode/dsh-muse-code) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-muse-code)): Meta Muse Code subscription provider and device-code sign-in for DeepSeek Harness.
- [Abyssal Whale](https://github.com/TheStreamCode/deepseek-harness-theme-abyssal-whale) ([npm](https://www.npmjs.com/package/@thestreamcode/dsh-abyssal-whale)): an OLED-first static pixel-art theme with whale artwork and cobalt accents.

## License

[MIT](LICENSE) © 2026 Michael Gasperini.

This is an unofficial community plugin. It is not affiliated with or endorsed by DeepSeek. DeepSeek and DeepSeek Harness are trademarks of their respective owners.
