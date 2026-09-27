# Choose MVP Source Portfolio

Type: grilling
Status: resolved
Blocked by: 01, 04, 14, 15, 16

## Question

Which approved Sources should the MVP include, and what explicit coverage floor, attribution commitments, and fallback boundaries make that portfolio credible and operable?

## Comments

- User selected France Travail and La bonne alternance, and proposed Welcome to the Jungle, LinkedIn, and Indeed. Tickets 14-16 established that the additional platforms lack approved MVP ingestion channels.

## Answer

MVP uses two delivery Sources: France Travail as broad primary Source and La bonne alternance as narrower alternance Source. La bonne alternance Upstream Publishers do not count as separate Sources without direct approved integration.

MVP is private, local, single-user, and non-commercial. It has no advertising, affiliate tracking, sponsored ranking, lead sales, subscriptions, or raw-data access. Public release and monetization architecture are out of scope; either would require a new Source permission review, including written DGEFP approval for La bonne alternance.

Ingest only La bonne alternance `jobs`; exclude recruiter leads because they are not Job Listings. Preserve Upstream Publisher and upstream ID, and group overlapping France Travail Job Listings into one Employment Opportunity while retaining every Source link.

Welcome to the Jungle, LinkedIn, and Indeed stay outside MVP. No scraper or speculative adapter may be built. Each can enter only after express written permission and supported technical access cover ingestion, transformation, geocoding, mapping, deduplication, public display, retention, freshness, removal, attribution, links, quotas, and termination.

Result cards may be compact, but an internal detail page must preserve contractually required full content, logos, Source, update date, license link, attribution, and disclosed transformations before outbound application. A permitted working application destination is required; the external Source may require authentication. Product makes no promise that every destination is account-free.

Launch requires successful nationwide reconciliation from both Sources. During temporary failure, serve only still-valid data inside Source freshness limits, visibly flag degradation, and suppress stale data. Never scrape as fallback.

No public coverage or marketing claim belongs in this local MVP.
