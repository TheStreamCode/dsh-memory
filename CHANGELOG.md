# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses [Semantic Versioning](https://semver.org/).

## [2.0.1] - 2026-12-29

### Changed

- Removed `dsh.client.immediately` from the client bundle so it is not stage-one prefetched and can run under DSH script isolation.
- Added `AGENTS.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `TRADEMARKS.md` and `.editorconfig` to the npm package, so `npm run validate` passes from the unpacked tarball.

## [2.0.0] - 2026-12-28

### Changed

- Workspace notes now use DSH `0.4` workspace ids and environment directories instead of working-directory paths. A note follows its workspace when a session runs in a secondary folder or moves its working directory, and workspaces sharing a directory remain distinct.
- Storage format version 2 stores canonical `workspaceIds`. Existing version 1 path-scoped notes migrate atomically when their directory maps to one workspace; unregistered or shared paths remain readable as legacy path notes. The HTTP API and tool accept `workspaceIds` while keeping deprecated `workspace`/`workspaces` path inputs.
- DSH `0.4.0-rc.1` compatibility: `engines.dsh` is now `^0.4.0-rc.1`. CI workflows use `actions/checkout@v7` and `actions/setup-node@v7`.

## [1.4.0] - 2026-12-25

### Added

- Workspace-scoped notes can target several workspaces at once (issue #7). The Memory page's Add note and Edit note forms use a checkbox list of workspaces, and a multi-workspace note is recalled, searchable, editable, and forgettable from any of its target workspaces while appearing once in a group headed by all of its targets. The store and HTTP API accept a `workspaces` array, keep the legacy `workspace` field as the first target, and load existing single-workspace files without migration. Duplicate detection and `maxEntriesPerScope` apply to the exact target set.

### Fixed

- Empty or whitespace-only `cwd` values no longer resolve to the host process's `process.cwd()` during workspace matching, preventing workspace notes for the host directory from leaking into workspace-less calls. `buildInjection` also trims non-empty `cwd` values before matching and formatting the section header.
- Notes loaded from disk are normalized to NFC like newly saved notes, so decomposed (NFD) entries deduplicate properly against incoming notes.
- `createMemoryStore` rejects non-positive `maxEntriesPerScope` and `maxTextChars` values by falling back to defaults instead of evicting existing notes on every write.
- Multi-keyword CJK queries (Chinese, Japanese, Korean) match unspaced stored text by substring fallback without loosening Latin word-boundary matching.

## [1.3.0] - 2026-12-21

### Added

- The Memory page and `PATCH /api/dsh-memory/entries/:id` can move an existing note between Global and Workspace scopes or to another workspace. The edit form exposes Scope and Workspace selectors, matching the Add note form, and the API validates workspace paths and duplicate text in the destination scope while still accepting text/kind-only updates (issue #5). An explicit move into a full destination scope is rejected instead of evicting its notes, with localized error copy on the page.

### Fixed

- The open Kind, Scope and Workspace lists on the Memory page now stay readable in the dark theme: the native select popup gets the theme's surface and text colors instead of white rows with light text (issue #1).
- The Memory page now offers the Workspace scope and lists DSH's registered workspaces even when the store has no workspace notes yet, so the first workspace note can be created from the page. Previously the Scope field appeared only after a workspace note already existed, and the Workspace list was built only from stored notes.

## [1.2.1] - 2026-12-20

### Changed

- The README link to the Abyssal Whale theme now points to its scoped npm package (`@thestreamcode/dsh-abyssal-whale`).

## [1.2.0] - 2026-12-20

### Added

- Memory page copy, buttons, confirmations, counters, announcements and inline errors follow the DSH interface language. The Client registers a `dsh-memory` locale namespace with dictionaries for the eight shipped locales (English, Chinese, Japanese, Spanish, French, German, Russian and Portuguese); English is the fallback for missing keys and for a page rendered without the locale seat.

### Fixed

- Automatic recall skips a note that does not fit in the remaining prompt budget instead of stopping that scope at the note and hiding older notes that still fit.
- The prompt-context header and the `N more notes not shown` footer now describe that omission accurately: a skipped note can be newer than notes that are shown, because selection walks newest first and keeps the notes that fit.
- Stored notes with timestamps outside the range the Date type can format no longer break the `memory` tool or the Memory page; loading falls back to a usable timestamp.
- Storage loading ignores a UTF-8 BOM, saving and loading replace lone surrogates with U+FFFD, and missing short id prefixes return 404.
- The Memory page formats dates with the active DSH interface locale and the browser time zone, so an English interface no longer shows a month name from the machine's OS locale; it also exposes the character counter to assistive technology and handles Escape from any control in the editor.

### Changed

- README documents the interface languages and locale-aware dates, how to override the plugin configuration in `cordis.patch.yml`, the accepted setting ranges, Unicode normalization and how text length is counted, and the recall budget behavior.

## [1.1.2] - 2026-12-19

### Added

- Original pixel-art cover artwork at the top of the README (`assets/cover.webp`), included in the npm package.

## [1.1.1] - 2026-12-19

### Changed

- Published from the `v1.1.1` tag by the GitHub Actions trusted-publishing workflow with npm provenance. No functional changes from 1.1.0.

## [1.1.0] - 2026-12-19

### Added

- The package declares the Node 24 runtime it already requires.

### Changed

- Automatic recall is now a dynamic prompt context that DSH materializes as a sourced user-role snapshot, not a system-prompt section. The block marks notes as untrusted data, and documentation explains that earlier snapshots can remain in a conversation until DSH compacts it.
- The **Memory** page routes accept only the authenticated owner principal; non-owner Peers receive 403.
- Documentation now states per-snapshot character limits and the lifetime of earlier context snapshots accurately.
- The npm tarball includes the repository policy templates required by `npm run validate`, so the full check and test suite passes from the packed package.
- The package is published as `@thestreamcode/dsh-memory` with public npm metadata, trusted-publish workflow and registry installation documentation.

### Fixed

- Recall and the memory tool now resolve the session's effective working directory, including a Host-committed move, instead of the original project path only.
- Tool lookup tolerates an unavailable tool registry, and prompt-context copy no longer claims recall or a tool that the current configuration may not provide.

### Security

- SECURITY.md now discloses that earlier prompt-context snapshots can remain in DSH conversation history and summaries until compaction, even after a note is edited or forgotten.

## [1.0.0] - 2026-12-18

### Added

- `memory` tool with search, remember, update and forget actions for global notes and notes tied to the current workspace.
- A compact, deterministic system-prompt block with the newest global and current-workspace notes within a 1,500-character budget.
- Minimal **Memory** page with scope grouping, text filter, inline add and edit, delete confirmation and note provenance.
- Local atomic JSON persistence with corrupt-file quarantine and in-process keyword search.
- Freshness-based limits: a scope keeps 30 notes by default and newer notes overwrite its least recently updated entries. The tool description asks the agent to save only important, relevant notes and to search before adding.
- Focus restoration, visible status feedback, filter-aware counts and reduced-motion support.
