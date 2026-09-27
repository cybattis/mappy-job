# Define Implementation Handoff

Type: grilling
Status: resolved
Blocked by: 13

## Question

How should resolved decisions become one implementation-ready private-local MVP handoff, and in what dependency order should an implementation agent build and verify vertical slices without re-deciding settled scope or adding public-product infrastructure?

## Comments

- Normative implementation handoff: [`../spec.md`](../spec.md).

## Answer

Use `spec.md` as normative implementation artifact, with `CONTEXT.md`, ADRs, and linked resolved tickets as supporting authority. Prototype remains visual reference only and must not be promoted as production code.

Implement seven vertical slices in dependency order: local runtime foundation; France Travail end-to-end; geography/search; Atlas split UI; La bonne alternance plus grouping; lifecycle/local operations; hardening and acceptance.

Each slice includes module-interface tests, database integration tests, and runnable owner journey before next slice. Final phase validates complete acceptance gates and five real owner journeys.

Implementation planning creates only first executable slice and near-term blockers, not speculative full backlog. Material ambiguity becomes new decision ticket. Implementation must not add public, multi-user, account, moderation, monetization, or future-public infrastructure.

Implementation stops only when every acceptance gate passes and owner confirms app useful. Out-of-scope features remain absent.
