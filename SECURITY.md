# Security policy

## Supported versions

Security fixes are provided for the latest release on the main branch.

## Reporting a vulnerability

Please report suspected security issues privately through the repository's **Security** tab using **Report a vulnerability**. Do not include real Memory notes, credentials or private session data; use synthetic notes and redact screenshots.

## Design boundary

Memory has no runtime dependencies and makes no network requests of its own. Notes are stored unencrypted in a local JSON file under `$DSH_HOME/storages/dsh-memory.json` and reach the active model as user-role prompt context, so users should never store secrets in Memory and should treat saved text as untrusted data. DSH can keep earlier prompt-context snapshots in a conversation's history and summaries until compaction, so editing or forgetting a note does not erase text already delivered to that conversation. The Memory page and its routes accept the authenticated owner principal only; non-owner Peers receive 403. They must not be exposed without the DSH Web server. Changes that add telemetry, remote storage, dependency-based execution, non-owner access to notes or access to notes from another workspace in the agent tool are out of scope.
