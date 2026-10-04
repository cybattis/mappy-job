# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Project backlog

[BACKLOG.md](../../BACKLOG.md) is the root entry point for post-MVP work.
Its remaining-work section is generated from every numbered implementation ticket
(23 onward) in `.scratch/france-job-map/issues/`. Tickets 01–22 remain resolved
design decisions, not completed implementation. The original backlog path links
here for compatibility.

1. Run `pnpm backlog` to read current statuses, unchecked counts, and dependencies.
2. Read the linked ticket and its unchecked acceptance criteria before choosing work.
3. Update the ticket's `Status:` line (existing bold labels are supported), checklist,
   and verification evidence together. Keep partial criteria unchecked. A resolved
   ticket must have every criterion checked; `ready-for-agent` is triage readiness,
   not proof that dependencies are resolved.
4. Run `pnpm backlog:update` and `pnpm backlog:check` before committing ticket changes.

Use `in-progress` for active implementation, the canonical triage labels for pending
work, and `resolved` for verified completion. Add new implementation tickets with
the next unused number, a status, a `Blocked by:` line (`none` when independent),
and an acceptance checklist. The backlog includes new numbered tickets automatically.
Edit the scope map and introduction directly in `BACKLOG.md`; the refresh command
replaces only the marked remaining-work section. `docs/mvp-v2-progress.md` records
slice evidence and policy overrides; issue checklists remain the completion record.
When an acceptance criterion conflicts with a recorded owner override, reconcile
that criterion before implementing it or claiming completion.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
