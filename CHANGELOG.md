# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-18

### Added

- `memory` tool with search, remember, update and forget actions for global notes and notes tied to the current workspace.
- A compact, deterministic system-prompt block with the newest global and current-workspace notes within a 1,500-character budget.
- Minimal **Memory** page with scope grouping, text filter, inline add and edit, delete confirmation and note provenance.
- Local atomic JSON persistence with corrupt-file quarantine and in-process keyword search.
- Freshness-based limits: a scope keeps 30 notes by default and newer notes overwrite its least recently updated entries. The tool description asks the agent to save only important, relevant notes and to search before adding.
- Focus restoration, visible status feedback, filter-aware counts and reduced-motion support.
