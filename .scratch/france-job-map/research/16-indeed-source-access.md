# Indeed Source Access

Research date: 2026-09-26

## Decision

**Do not approve Indeed as an MVP Source.** Current public Indeed materials do not offer an official Job Search API, downloadable licensed dataset, or feed that authorizes this project to ingest, transform, map, deduplicate, retain, republish, and link current French Job Listings.

Indeed has official partner APIs and an XML integration, but their documented direction is **into Indeed**: ATSs, agencies, and employers send their own Job Listings and hiring data to Indeed. They are not a general export of Indeed search inventory. The public developer agreement grants only API-specific, purpose-limited access that Indeed may choose to provide after verification; it grants no implied license to Indeed Job Listings.

A permission-request path exists through Indeed's Partner platform and a negotiated written agreement. Treat it only as a lead, not approval: the public materials do not promise acceptance, France coverage, access to search inventory, or rights matching this MVP. Require a signed grant covering every needed operation before implementation.

Website scraping is unsupported and contractually prohibited without express written permission. `robots.txt` is not enough: the Terms conditionally permit crawling only as described there while separately prohibiting scraping, extraction, reproduction, duplication, copying, exploitation, and automated data mining. French listing/search paths are also disallowed in current robots rules.

## Access matrix

| Channel | What official material supports | MVP decision |
|---|---|---|
| Public Job Search API or licensed listing export | No current public product found in Indeed Partner Docs. Current documented products concern job ingestion, advertising, applications, disposition, candidates, interviews, and employer integrations. | **Not available / not approved** |
| Job Sync API | ATS sends comprehensive, near-real-time Job Listings for paid clients to Indeed. ATS must be source of truth and may not submit another job board's content. | **Wrong direction and purpose**; cannot retrieve Indeed inventory |
| XML API/feed | ATS supplies client Job Listings to Indeed under same source-of-truth, paid-client, freshness, and policy controls. | **Wrong direction and purpose**; not an Indeed-to-publisher feed |
| Indeed Apply, Disposition Sync, candidate/interview APIs | Exchange application or hiring-process data for authorized employers/integrations. | **Not listing-discovery access** |
| Affiliate/publisher program elements and XML references in current Terms | Terms still describe supplied job-search results, Jobroll, search box, links, insertion code, and XML API. Affiliate rules prohibit modifying program elements without written consent, redistributing results beyond display to site end users, and storing any job-search content. | **Does not satisfy MVP**: mapping, normalization, deduplication, and retention conflict absent a separate written grant |
| Partner/developer application | Indeed may provide selected APIs, documentation, sandbox, and keys after agreement and verification. License remains limited to documented integration purpose; no implied license exists. | **Permission-request path only** |
| Website crawling/scraping | Site Terms ban automated access/data mining without express written permission and ban crawling, scraping, extraction, reproduction, copying, and exploitation; conditional robots permission is only crawling permission. Current robots file disallows `/emploi/`, `/emplois/FR/`, `/job/`, `/viewjob`, `/voir-emploi`, search APIs, and related routes. | **Prohibited/unsupported** |

## Currently approved use

None for this MVP's required Source behavior.

The public Developer Agreement is not a blanket license. Indeed says it **may** grant a limited, non-exclusive, non-transferable license to one or more selected APIs, solely to build the documented Integration or exchange documented information. Access is subject to API documentation, guidelines, verification, monitoring, and termination. No implied license is granted. That framework cannot itself authorize retrieval or republication of Indeed's current French Job Listings. Source: [Indeed Developer Agreement](https://docs.indeed.com/legal-terms/developer-agreement).

Current Job Sync and XML documentation confirms inbound scope:

- Job Sync requires a comprehensive list of an ATS's client jobs, near-real-time create/update/expiry delivery, and matching client career-site data.
- Only paid ATS clients qualify; integrations in beta and test jobs are excluded from production.
- ATS software must be source of truth; partners must not submit content from another job board or ATS.
- XML API carries materially same inbound rules.

These channels can publish an employer's or ATS client's Job Listings **to Indeed**. They do not return Indeed search results for an aggregator. Sources: [Job Sync API](https://docs.indeed.com/job-sync-api), [Job Sync API guide](https://docs.indeed.com/job-sync-api/job-sync-api-guide), [Additional API Terms and Guidelines: Job Sync and XML](https://docs.indeed.com/legal-terms/additional-api-terms-and-guidelines).

## Permission-request path

Use [Indeed Partner Home](https://partners.indeed.com/) and the Partner Developer Agreement process to ask for a negotiated integration. Public terms say Indeed may choose to provide Developer Portal access and may grant selected API access after verification. This is a discretionary negotiation path, not a published entitlement or self-service Job Search API. Sources: [Indeed Developer Agreement](https://docs.indeed.com/legal-terms/developer-agreement), [Third-Party Developer Agreement](https://docs.indeed.com/legal-terms/developer-agreement-third-party), [Indeed Partner Policies & Guidelines](https://docs.indeed.com/policies/indeed-partner-policies-guidelines).

Before changing Source status, obtain written Indeed approval that expressly covers:

1. Current Job Listings located in metropolitan France and five overseas departments and regions.
2. Automated bulk retrieval plus nationwide reconciliation and deletion signals.
3. Storage and retention of listing bodies, IDs, dates, company data, locations, salary, source and application URLs, and any media.
4. Normalization, geocoding, mapping, ranking, snippets, transformation, and deduplication into Employment Opportunities.
5. Public display to individual Job Seekers, direct linking/application destinations, attribution, branding, and freshness disclosures.
6. Non-commercial MVP operation, later monetization boundaries, quotas, sublicensing/onward-access limits, GDPR roles, termination deletion, and audit duties.
7. Conflict resolution against affiliate restrictions that prohibit modification, redistribution, and storage.

No implementation should begin from a sales conversation, portal registration, API key, robots allowance, or undocumented endpoint. Approval requires signed terms or written permission specific enough to satisfy project Source gate.

## Affiliate/publisher evidence

Indeed's current general Terms include an **Indeed Affiliate Acceptable Use Policy**, last updated July 14, 2023. It refers to supplied job-search results, Jobroll, a Job Search Box, links, insertion code, Indeed branding, and an XML API. Even if Indeed accepts this project as an Affiliate, default rules do not permit required MVP processing:

- program elements cannot be modified without written consent;
- results cannot be redistributed except display on Affiliate site to end users who generated them;
- no job-search content may be stored;
- API use must follow Indeed-provided request, frequency, complexity, and other guidelines;
- Indeed retains discretion over access and compensation.

Storage prohibition alone defeats retained canonical ingestion. Modification restriction blocks normalization, mapping, and likely deduplication unless Indeed grants written exceptions. This legacy/current policy text proves a possible negotiated relationship, not available licensed inventory. Source: [Indeed Terms of Service, Affiliate Acceptable Use Policy](https://www.indeed.com/legal).

## Scraping and robots

Indeed Site Rules prohibit users from:

- accessing Site data by automated means without permission;
- using bots, scrapers, spiders, AI, or Agentic AI to access or data-mine Site content without express written permission;
- crawling, scraping, extracting, reproducing, duplicating, copying, selling, exploiting, trading, or reselling Site content;
- modifying, adapting, translating, reformatting, reselling, framing, or reverse-engineering Site portions.

Terms say crawling permission is conditionally granted only as outlined in `robots.txt`. That narrow crawler permission does not grant extraction, transformation, retention, or republication rights. Current robots rules also expressly disallow French and job-detail/search routes including `/emploi/`, `/emplois/FR/`, `/job/`, `/viewjob`, `/voir-emploi`, `/api/getrecjobs`, `/ita/v1/publisher`, `/rss`, and `/offers`. Sources: [Indeed Terms of Service, Site Rules](https://www.indeed.com/legal), [Indeed robots.txt](https://www.indeed.com/robots.txt), [Indeed France robots.txt](https://fr.indeed.com/robots.txt).

Therefore:

- no HTML scraping;
- no use of private JSON, GraphQL, RSS, or browser endpoints;
- no crawler fallback when partner/API access is absent or fails;
- no inference of reuse permission from indexing by search engines or reachable listing pages.

## Product implications

- Keep Indeed outside approved Source portfolio and nationwide Source count.
- Do not build an Indeed adapter against public pages or undocumented endpoints.
- A plain manually curated link to Indeed's home/search experience is different from ingesting Job Listings, but does not meet Source coverage requirements.
- Reassess only after Indeed supplies signed terms and technical documentation granting outbound Job Listing access with storage, transformation, display, retention, deletion, and linking rights.
- If permission arrives, legal review must reconcile API-specific terms, Developer Agreement, Affiliate policy, Site Terms, France/EU data rules, branding, application-link behavior, and source-driven removal before launch.

## Primary official sources

- [Indeed Terms of Service](https://www.indeed.com/legal)
- [Indeed robots.txt](https://www.indeed.com/robots.txt)
- [Indeed France robots.txt](https://fr.indeed.com/robots.txt)
- [Indeed Partner Docs](https://docs.indeed.com/)
- [Indeed Developer Agreement](https://docs.indeed.com/legal-terms/developer-agreement)
- [Indeed Developer Agreement - Third Party Developer](https://docs.indeed.com/legal-terms/developer-agreement-third-party)
- [Additional API Terms and Guidelines](https://docs.indeed.com/legal-terms/additional-api-terms-and-guidelines)
- [2025 Indeed Partner Policies & Guidelines](https://docs.indeed.com/policies/indeed-partner-policies-guidelines)
- [Job Sync API](https://docs.indeed.com/job-sync-api)
- [Job Sync API guide](https://docs.indeed.com/job-sync-api/job-sync-api-guide)
- [Indeed Apply](https://docs.indeed.com/indeed-apply)
- [Indeed Partner Home](https://partners.indeed.com/)
