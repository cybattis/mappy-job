# Optional capability routes

Consult this catalog only when a task needs capabilities beyond its role defaults.
The live session catalog determines what is installed and exposed; load only the matching skill body.

Shared skill routes, consulted only for the matching task:

- Build and repair: `lean-build` for features; `surgical-patch` for focused fixes; `investigate-first` or `diagnosing-bugs` for uncertain failures; `safe-refactor` for structural changes; `migration` for compatibility transitions; `tdd` when test-first work is requested; `verify-and-stop` for completion checks.
- Design and evidence: `codebase-design` for module boundaries; `domain-modeling` for glossary or ADR changes; `research` for source-backed findings; `prototype` for disposable design experiments; `grilling` when the user requests a challenge to their plan.
- Review and delivery: `code-review` for standards/spec review; `caveman-review` for compressed diff review; `pr` for PR bodies; `caveman-commit` for commit messages.
- Agent instructions: `writing-for-agents` for agent documents; `skill-creator` for skill authoring; `skill-installer` for requested installs; `find-skills` for capability discovery; `openai-docs` for Codex/OpenAI behavior; `cavecrew` for its delegation workflow; `caveman-explore` for broad repository orientation.
- Token and cost work: `caveman-compress` for memory documents; `caveman-stats` for usage; `caveman-help` for commands; `caveman-discover` for LLM workflows; `caveman-evidence-review` for cloud evidence; `caveman-learn` for cost improvements; `caveman-setup` for gateway setup; `caveman-optimize` for candidate evaluation; `caveman-manage` for experiment lifecycle. Follow each skill's authorization requirements.
- Specialized development: `migrate-to-shoehorn`, `scaffold-exercises`, `setup-pre-commit`, `git-guardrails-claude-code`, or `wizard` only for their named tasks. Use `imagegen` for bitmap assets, not code-native visuals.
- Connected products: `plugin-management:plugin-management` for plugin management; `sites:sites` for Sites projects; `work-pets:create-pet`, `work-pets:pets`, and `work-pets:update-pet` for ChatGPT Pets. Use only when the user task calls for that product.
