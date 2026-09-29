## Codebase navigation

Use `codebase-memory-mcp` first for repository exploration to reduce token use and search time.

- Select this repository's project with `list_projects`; if absent, run `index_repository` with the workspace root.
- Use `get_architecture` for structure, `search_graph` for symbols, `trace_path` for callers and dependencies, and `get_code_snippet` for focused source reads.
- Scope queries to relevant paths and symbols; use bounded results and paginate only when needed.
- Check relevant paths with `check_index_coverage`. For missing or stale coverage, unavailable MCP tools, or literal searches, use targeted file search and reads.
- Read current files before editing; indexed results guide navigation, not proof of current contents or complete coverage.

## Agent skills

### Issue tracker

Issues live as markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical triage roles use default label names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.
