# Fixture catalog journey

Run `npm run test:fixture-journey` with Node 24, installed dependencies and a
running Docker daemon. The command uses the same PostGIS image as the runtime
harness, creates an isolated database, applies numbered migrations and checks
their custom-format backups. It never selects the owner's database or volumes.

The journey ingests authored synthetic data through `FixtureAdapter` and
`ingestFixture`, then proves that pending application destinations remain hidden.
It calls `checkDestination` with deterministic DNS and HEAD dependencies. These
dependencies simulate a permitted destination and make no upstream requests.
Only this disposable test database receives the simulated check and Available
promotion. The production catalog still excludes fixture Sources by default;
the ordinary offline demo and preview retain suppressed, non-applicable data.

The production `createServer`, catalog reader and React `CatalogPanel` then run
against real loopback HTTP. A DOM environment renders and selects the card,
checks original title, description and employer, Source and publisher provenance,
lifecycle, publication and check dates, location evidence, transformation
disclosures, attribution, terms metadata, license status and the permitted
destination. Fixture detail and its destination link are explicitly synthetic.
No upstream license or live destination verification is claimed.

The command also proves idempotent replay against complete database snapshots,
transaction rollback after an injected history-write failure, incomplete and
unknown-identity withdrawal protection, and complete reconciliation withdrawal.
After withdrawal, detail returns 404 and the rendered destination link disappears.
The DOM, server, database container and temporary backups are cleaned up.

This is an automated rendered journey, not a live Source synchronization or a
physical-browser test. `npm run test:journey` separately proves Compose startup,
static browser serving, persistence and the normal offline preview. Catalog
component tests cover multi-Source detail, unknown values, loading and errors.
