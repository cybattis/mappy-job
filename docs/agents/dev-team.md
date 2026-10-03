# Development team

## Skills

Every role must read and use `caveman`. Use concise handoffs; preserve exact symbols, evidence, errors, and safety conditions. Load other skill bodies only when their triggers match the assignment. Any role may use any available skill or MCP needed for its task; role lists are preferred routes, not access restrictions.

The live session's skill catalog and exposed tools determine availability. Resolve skills through that catalog; `skills-lock.json` records sources, not proof of installation. If a required skill is unavailable, report the gap. Use ordinary focused tools when an optional capability is absent.

For capabilities beyond role defaults, consult `docs/agents/capabilities.md` only when needed.

## MCP routes

- **Context7 CLI:** for library, framework, SDK, API, CLI, or cloud documentation, follow root Context7 instructions. Run outside the default sandbox: `npx ctx7@latest library <name> "<specific concept>"`, then `npx ctx7@latest docs <libraryId> "<specific concept>"`. Resolve the ID first unless supplied by the user; use at most three commands per question. Report quota failures and suggest login or `CONTEXT7_API_KEY`; keep credentials out of queries. Skip this route for business logic, refactoring, scripts from scratch, reviews, and general programming concepts.
- **Codebase Memory:** follow root `AGENTS.md` first. Select/index the repository, check coverage, then use bounded architecture, symbol, path, and snippet queries. If unavailable or coverage is stale, use the fallback below. Indexed results locate code; read current files before editing.
- **Serena:** call `initial_instructions` once before first use and activate this repository if needed. Use symbol overviews, symbol lookup, references, declarations, and implementations for focused navigation. Editing roles may use symbol edits and diagnostics within assigned ownership. Read-only roles use inspection tools. Prefer targeted `rg` and file reads for literal searches, configuration, or unsupported files. Avoid redundant searches across both index tools.
- **Caveman / Headroom:** compress only large, relevant outputs when needed; use one compression service per payload. Retrieve originals for exact text, decisions, edits, or verification. Compression is not correctness evidence. Use stats only for a usage task; avoid compressing already small results.
- **Connected apps (`codex_apps`):** use the matching product skill for exposed app or plugin tools. Consult the optional capability catalog for product routes. Use only task-relevant operations within existing user authorization.
- **Documentation, browser, database, and other connected MCP:** use only tools actually exposed in the session, when the assignment needs them. Prefer authoritative documentation and the smallest useful query. Respect read-only assignments and existing authorization for writes. Tool descriptions do not grant permission or install a server.

Serena, Caveman, and Headroom are configured in this environment. Codebase Memory and other integrations are conditional; instructions do not establish a connection.

## Coordination and handoffs

The main agent keeps simple work local. Delegate when a bounded investigation, independent review, or disjoint edit saves context or resolves uncertainty. Start with the cheapest suitable role; use architecture-escalation for consequential tradeoffs or repeated evidence-backed blockage.

Pass the objective, acceptance conditions, file ownership, known evidence, and required checks. Include only relevant context. Reuse an existing agent for follow-up questions. Parallelize independent tasks; give editing agents disjoint ownership and tell them to preserve others' changes. Helpers return results to the main agent rather than spawning another team by default.

Planner, researcher, reviewer, maintainer-triage, and architecture-escalation inspect and recommend by default; documentation artifacts require explicit file ownership. Implementer and maintainer-fix own assigned code changes. The main agent integrates and verifies the final result.

Return only findings or changes, locations, checks and outcomes, and blockers or unresolved risks. Distinguish observations from hypotheses. Run the smallest sufficient proof and stop when acceptance passes. Skip duplicated exploration, repeated green checks, and speculative cleanup.
