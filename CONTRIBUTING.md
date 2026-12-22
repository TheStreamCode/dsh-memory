# Contributing to Memory

Thanks for helping improve Memory. Bug reports, relevance improvements and focused page fixes are welcome.

## Scope

Memory is a small, local, curated notebook for DeepSeek Harness. Changes should preserve that scope:

- only important, durable notes: preferences, confirmed facts, decisions and verified lessons;
- newest notes win: stale notes are edited or replaced; when a scope (Global or an exact workspace target set) is full, adding a note drops its least recently updated notes, while an explicit move into a full destination scope is rejected instead of evicting its notes;
- no embeddings, vector databases, external services or hidden telemetry;
- no runtime dependencies, build step or network requests;
- no secrets or temporary task state in stored notes.

The tool instructions, retrieval, prompt budget, page, documentation and tests are in scope. Keep the stored file human-readable and keep the page usable with the keyboard.

## Development

Use Node.js 24. There is nothing to install.

```sh
node scripts/check.mjs
node --test
```

`npm run validate` runs both. Tests use temporary directories and synthetic notes; never commit real memory contents. Please also check UI changes in a real DSH client, with the DSH version, operating system and window size in the pull request.

## Pull requests

- Open an issue before larger behaviour or scoring changes.
- Keep a pull request focused on one concern.
- Update `CHANGELOG.md` for user-facing changes.
- Screenshots and test data must use synthetic notes and no private paths, session titles or credentials.
- Do not weaken tests or validation to make a change pass.

## Releases

Releases are made from `main`. Update the package version and `CHANGELOG.md`, run `npm run validate`, commit, push, then push the matching `vX.Y.Z` tag. A pushed tag runs `.github/workflows/publish.yml`, which validates the tagged tree and publishes the package to npm through GitHub Actions OIDC trusted publishing. No npm token is stored in the repository. Configure the package's trusted publisher for workflow `publish.yml` in repository `TheStreamCode/dsh-memory`; use `npm trust github` or the package settings on npmjs.com if the workflow filename changes. Never move a published tag or reuse a published version. After npm accepts the version, create the GitHub release. DSH users installed from npm get the new version through the built-in **Versions** section.

## License

By contributing code or documentation, you agree that your contributions are licensed under the [MIT License](LICENSE).
