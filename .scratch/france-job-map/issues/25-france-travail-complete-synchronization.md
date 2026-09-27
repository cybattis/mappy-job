# 25: France Travail complete synchronization

**What to build:** Let the Job Seeker use approved France Travail credentials to perform a complete nationwide synchronization and browse trustworthy Available Job Listings through the catalog journey established by the fixture Source. France Travail authentication, retrieval, pagination, quota handling, parsing, and checkpoint mechanics stay inside its deep Adapter.

**Blocked by:** 24/Fixture Source through trustworthy catalog.

**Status:** ready-for-agent

- [ ] Startup and synchronization obtain France Travail credentials only from runtime environment variables or mounted secret files, validate them without disclosure, and refuse synchronization when Source Registry approval or configured terms acceptance is absent.
- [ ] France Travail Adapter collects a complete nationwide view, handles pagination and quota signals, emits deterministic Source-neutral observations and completeness evidence, and satisfies the shared Adapter contract suite using sanitized fixture replay.
- [ ] Successful complete synchronization atomically stores approved Source evidence, required full detail, provenance, normalization metadata, safe application destinations, run diagnostics, and a committed checkpoint.
- [ ] Job Seeker can browse France Travail Employment Opportunities and inspect required Source name/logo, update date, attribution, license link, original values, disclosed transformations, Location Precision, lifecycle, and `Apply on <domain>` destination.
- [ ] Replaying the committed checkpoint is idempotent: unchanged Source observations do not duplicate Job Listings, Employment Opportunities, memberships, history, or state-changing audit entries.
- [ ] Failed, incomplete, or rejected-unknown-identity runs do not advance the checkpoint, prove withdrawals, or replace previously committed catalog state; sanitized failure diagnostics remain available without raw payload persistence.
- [ ] Module-interface tests, database integration tests, and a runnable owner journey prove complete synchronization from a clean database, trustworthy list/detail output, safe outbound application, idempotent replay, and atomic failure isolation.
