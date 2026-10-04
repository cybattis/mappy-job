# Agent skills

## Issue tracker

For remaining implementation work, start with [BACKLOG.md](BACKLOG.md) or run `pnpm backlog`. Issues live under `.scratch/<feature>/`; see `docs/agents/issue-tracker.md` for ticket updates and closure.

## Triage labels

Canonical triage roles use default label names. See `docs/agents/triage-labels.md`.

## Domain docs

Single-context layout: root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.

## Agent roles

For development orchestration, read the installed `lead-dev` skill. For agent assignments, skill selection, tool routing, and handoffs, read the installed `dev-team` skill. Consult `capabilities` only when the task needs skills beyond role defaults.

Project agent definitions live in `.codex/agents/`; select roles according to their descriptions. The main agent's model and effort defaults live in `.codex/config.toml`.

The main agent owns direct work, coordination, integration, and final decisions. Return a verified integrated result.
