# Memory reference

Detailed behaviour of the Memory plugin: the tool, automatic recall, the Memory page, storage and
limits. For install, configuration and troubleshooting, see the [README](../README.md).

## At a glance

| | |
| --- | --- |
| Package | `@thestreamcode/dsh-memory` |
| Type | DeepSeek Harness Host + Client plugin bundle |
| Verified with | DSH `0.4.0-rc.1` Web on Windows 11 |
| Runtime dependencies | None |
| Storage | Local JSON under `$DSH_HOME/storages/dsh-memory.json` |
| Automatic recall | Global notes plus notes targeting the session workspace in a dynamic prompt context, capped at 1,500 characters per snapshot |
| Workspace identity | DSH `0.4` workspace ids, with all directories of the workspace's environment |
| Saved notes | 30 per scope by default; newer notes replace the least recently updated ones |

## What the agent can do

The `memory` tool has four actions:

| Action | Arguments | Behaviour |
| --- | --- | --- |
| `search` | `query`, optional `kind`, `scope`, `limit` | Keyword search over global notes and notes targeting the current workspace. Omit `query` to list recent notes. |
| `remember` | `text`, optional `kind` (`preference`, `fact`, `decision`, `lesson`), optional `scope` | Add one short, important note. The default scope is the session workspace, or global when there is none. The Memory page can attach a note to several workspaces. |
| `update` | `id`, new `text` and/or `kind` | Correct a note. |
| `forget` | `id` | Remove a note from the store and future prompt contexts. |

Memory is curated, not a log. The tool description tells the agent to save sparingly: only durable preferences, confirmed facts, decisions and verified lessons that will matter in future sessions, never secrets or temporary state. Before saving, the agent searches for an existing note on the same topic and updates it instead of stacking another. An exact duplicate in the same scope (Global, or the same set of workspace targets) returns the existing note instead of adding a new one.

Search is keyword based, with accents folded, ids and workspace names searchable. It is not semantic: add distinctive words to notes you want to find later, and use `search` before saving if you are unsure.

## Automatic recall and prompt safety

When `injectMemories` is on, the Host contributes a dynamic prompt context named `memory:long-term`. DSH materializes it as a sourced user-role snapshot, not as a system-prompt section, so note text does not receive system-instruction authority. The snapshot is built from:

- every global note, and
- every note that targets the session's workspace (matched by DSH workspace id; when a note targets several workspaces, any one of them). A legacy path note whose directory was not migrated matches the session's environment directories or effective working directory.

A session's workspace membership is authoritative: `workspaceRegistry.resolveBySession` selects the workspace even when the session's current directory moves or sits in a secondary folder of a multi-folder environment. Directory matching is only the fallback for legacy path notes and profiles without a workspace registry. Notes from other workspaces are not included. The block is limited to `maxInjectedChars` characters (1500 by default), alternates between global and workspace notes, and names the note ids so the agent can update or forget them. Unchanged notes produce identical text; new notes appear from the next model step. The block marks notes as untrusted data rather than instructions, but no wording makes a language model immune to hostile text. Only save notes you would trust to appear in a prompt; this is a data boundary, not a sandbox.

If the next note in a scope does not fit the remaining budget, the injector skips it and tries older notes that do fit; it stops when no remaining note fits. A long note can therefore be omitted while shorter, older notes are still recalled, so a note missing from the block is not necessarily older than the notes shown. The block's header says this, and its `N more notes not shown` footer warns that the omitted notes may be newer; `memory search` reaches them.

DSH keeps earlier prompt-context snapshots in conversation history until it compacts that conversation. A changed snapshot is marked as replacing earlier versions, and the tool and page always use the current store, but a forgotten or edited note can remain in that conversation's history and summaries. This plugin cannot rewrite DSH conversation history. Without a workspace, only global notes are recalled; workspace notes are not included.

The context registration is required, so DSH's optional runtime-context suppression does not remove automatic recall. Set `injectMemories: false` to keep the tool and page without recall.

## Memory page

Open **Memory** from the sidebar. The page lists notes grouped by scope, with a text filter, a character count, and the note's kind and provenance (the session that saved it or the page). You can:

- add a note, global or scoped to one or more workspaces; the Workspaces checkbox list includes every workspace registered in DSH, so a workspace note can be created before that workspace has any notes;
- edit its text, kind, scope or workspace targets inline, moving a note between Global and one or more workspaces; a move into a full destination scope is rejected instead of evicting its notes;
- delete a note after an inline confirmation.

The page talks only to the plugin's authenticated routes, which accept the owner principal only. Non-owner Peers of the Host receive 403 from those routes. `PATCH /api/dsh-memory/entries/:id` accepts `text`, `kind`, `scope` (`global` or `workspace`), and canonical `workspaceIds` (a non-empty array of DSH workspace ids); the deprecated path fields `workspaces` (a non-empty array of valid paths) and `workspace` (one path string) are still accepted for legacy clients. One workspace target family may be sent at a time. Moving a note to a workspace needs at least one target, and duplicate text in the destination scope or a full destination scope is rejected. Requests that send only `text` or `kind` keep their previous behaviour. Notes saved by the agent in a workspace show up there too. Workspace notes can be created from the page or by the agent while working in that workspace; a note targeting several workspaces appears once, grouped under all of its targets. Workspace choices come from DSH's registered workspaces and are keyed by workspace id, so two workspaces sharing a directory remain separate.

## Storage format

Notes live in one human-readable file at `$DSH_HOME/storages/dsh-memory.json`. There is no database, telemetry or external request. Every write is atomic: the new file is written to a temporary file and renamed into place, and the in-memory list changes only after the write succeeds. Writes are serialized within the Host process. If the file cannot be parsed, it is renamed to `dsh-memory.json.corrupt-<timestamp>.json` and memory starts empty rather than silently overwriting it.

Text is normalized before it is stored: Unicode NFC, lone surrogates replaced with U+FFFD, runs of whitespace collapsed to one space, and the ends trimmed. `maxTextChars` counts UTF-16 code units in the normalized text, the same unit the page's character counter and textarea limit use; `maxInjectedChars` counts the same unit over the assembled block. A UTF-8 BOM at the start of the stored JSON file is ignored.

Storage format version 2 stores only the text, kind, scope, timestamps, workspace targets, and the id of the saving session or the `ui` origin. A canonical workspace note stores its ordered, de-duplicated `workspaceIds` array. Existing format-version-1 files with path-based `workspace` or `workspaces` fields load without loss and are upgraded atomically to version 2. During migration, every path of a legacy note is mapped to a workspace id only when it names exactly one registered workspace directory (main or secondary folder of its environment). Notes whose paths are unregistered or shared by several workspaces remain intact as legacy path notes and keep working through directory fallback; editing one in the Memory page lets you assign it to a registered workspace. A migration conflict with an existing duplicate or a full destination bucket leaves the legacy note in place instead of dropping or duplicating data.

Deleting or disabling the plugin does not erase the file. Delete `dsh-memory.json` if you want to remove all notes. This plugin is designed for a single DSH profile; two DSH processes sharing the same `$DSH_HOME` are not synchronized.

## Limits and trade-offs

The prompt fills its budget newest first, and search uses recency to break ties. The injector is intentionally small so the prompt stays predictable. It walks notes newest first and keeps those that fit the cap, so a recent note can be skipped when it does not fit while an older, shorter one is included; use `memory search` to reach the omitted notes.

## Files

| File | Role |
| --- | --- |
| [`index.js`](../index.js) | Host entry: tool, prompt context, owner-only authenticated routes |
| [`lib/store.js`](../lib/store.js) | JSON-backed store, validation, search, prompt context |
| [`lib/tool.js`](../lib/tool.js) | Raw DSH `memory` tool definition |
| [`client.js`](../client.js) | Memory page, sidebar icon and the eight locale dictionaries |
| [`cordis.patch.yml`](../cordis.patch.yml) | Bundle patch with default configuration |
| [`locale/en.json`](../locale/en.json) | Plugin page title and description |

## More DeepSeek Harness projects

Other unofficial projects from the same author:

- [Translator](https://github.com/TheStreamCode/dsh-translator): a Translator sidebar page that translates between 187 languages with the active chat model, streaming output and bounded rolling history.
- [Quick Search](https://github.com/TheStreamCode/dsh-search): free-first web search with optional Exa, Tavily, Brave and Baidu Qianfan keys, keyless DuckDuckGo and Bing fallback, weather and scholar tools, and an API-key settings page.
- [Prompt Enhancer](https://github.com/TheStreamCode/dsh-prompt-enhancer): rewrites a composer draft with the chat model or a pinned model, using recent chat context, an editable system prompt and a sidebar page.
- [Pod](https://github.com/TheStreamCode/dsh-pod): a local crew of custom expert agents with direct chats, private memory, opt-in routines, Gaze 3D portraits, slash-command teams and native Agent Teams delegation.
- [Muse Code for DeepSeek Harness](https://github.com/TheStreamCode/dsh-muse-code): Meta Muse Code subscription provider and device-code sign-in for DeepSeek Harness.
- [Abyssal Whale](https://github.com/TheStreamCode/deepseek-harness-theme-abyssal-whale): an OLED-first static pixel-art theme with whale artwork and cobalt accents.
