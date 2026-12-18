# Security policy

## Supported versions

Security fixes are provided for the latest release on the main branch.

## Reporting a vulnerability

Please report suspected security issues privately through the repository's **Security** tab using **Report a vulnerability**. Do not include real Memory notes, credentials or private session data; use synthetic notes and redact screenshots.

## Design boundary

Memory has no runtime dependencies and makes no network requests of its own. Notes are stored unencrypted in a local JSON file under `$DSH_HOME/storages/dsh-memory.json` and reach the active model as prompt context, so users should never store secrets in Memory. The page's routes are authenticated by the DSH Web server and must not be exposed without it. Changes that add telemetry, remote storage, dependency-based execution or access to notes outside the current workspace scope are out of scope.
