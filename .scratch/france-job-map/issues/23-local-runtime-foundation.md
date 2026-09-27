# 23: Local runtime foundation

**What to build:** Give the Job Seeker one command that starts a private, loopback-only application with persistent PostgreSQL/PostGIS storage and a visible readiness result. Startup must establish the smallest production-shaped shell needed by later vertical slices: numbered migrations, automatic pre-migration backup, seeded Source Registry, runtime secret boundaries, and a fixture-capable test harness.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] One Docker Compose command starts the app and PostgreSQL/PostGIS with persistent volumes, serves the browser application on `127.0.0.1`, and keeps the database inaccessible outside the Compose network.
- [ ] Startup validates database connectivity, required extensions, schema version, Source Registry configuration, runtime credential presence, and latest backup state, then exposes clear ready or degraded status without exposing secrets.
- [ ] Non-local Host and Origin requests are rejected, and Source credentials never enter browser assets, database records, logs, or backups.
- [ ] Numbered forward migrations run only after a successful custom-format backup; migration or backup failure leaves prior canonical data recoverable and reports degraded startup.
- [ ] France Travail and La bonne alternance exist only as approved Source Registry entries with versioned terms, permission, cadence, retention, attribution, allowed-operation, and domain constraints; no Source API call is required yet.
- [ ] Automated tests can start an isolated PostGIS database, apply migrations, load deterministic fixtures, and exercise module interfaces and HTTP readiness through the same production-shaped boundaries.
- [ ] A runnable owner journey proves clean startup, persistent restart, readiness reporting, loopback protection, and pre-migration backup behavior.
