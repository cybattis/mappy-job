# Define Listing Availability Lifecycle

Type: grilling
Status: resolved
Blocked by: 05

## Question

What freshness, synchronization, withdrawal, application-link validation, and Source-failure rules determine when a Job Listing becomes available, stale, hidden, or removed?

## Comments

## Answer

Job Listing state is `Available`, `Stale`, `Withdrawn`, or `Suppressed`. State precedence is `Suppressed > Withdrawn > Stale > Available`. Clearing suppression triggers complete reevaluation; it never directly restores availability.

An Available Job Listing appears in search and remains current under Source policy, has a permitted valid application destination, and has no active suppression. All other states remain hidden. “Removed” describes storage deletion, not lifecycle state.

Poll France Travail incrementally and complete atomic nationwide reconciliation every 24 hours. Import La bonne alternance full export daily after its 03:00 rebuild. Incremental runs may add or update records but never prove withdrawal. A complete view counts only when every required partition/export step succeeds.

France Travail listings become Stale 24 hours after last successful complete reconciliation. La bonne alternance listings become Stale 36 hours after export `lastUpdate`. Hide stale records until successful complete reconciliation confirms they remain present, unexpired, valid, and unsuppressed.

A listing becomes Withdrawn immediately when Source explicitly closes or deletes it, Source expiry passes, or it is absent from successful complete reconciliation. Partial or failed synchronization never proves withdrawal. Reappearance with same Source ID may become Available after normal validation while retaining lifecycle history.

Validate application destinations on ingest and daily without submitting forms. Suppress immediately for malformed or unsafe URL, HTTP 404/410, blocked destination, or redirect outside permitted domains. Retry timeouts, rate limits, and HTTP 5xx; suppress after three failed checks spanning at least 24 hours. Automated destination suppression clears after two successful validations at least one hour apart. Manual, legal, safety, privacy, discrimination, and Source-request suppressions require explicit clearance.

Manual suppression records reason and audit evidence, takes effect immediately, and survives Source re-ingestion. On withdrawal, immediately remove listing body, contact details, and public/search copies. Retain minimal Source ID, Upstream Publisher, lifecycle timestamps, status, and non-personal deduplication fingerprint for 90 days, then delete or irreversibly aggregate. Suppression evidence follows separately approved case-retention policy.
