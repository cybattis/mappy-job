# Welcome to the Jungle Source Access

Checked: 2026-09-26

## Decision

**Do not approve Welcome to the Jungle as an MVP Source.** No reviewed first-party material grants this project current access to ingest, transform, map, deduplicate, display, retain, and link Welcome to the Jungle Job Listings. No public Job Listing API, outbound feed, licensed dataset, or aggregator/republication program with those rights was documented on the official candidate, Solutions, help, legal, privacy, robots, or ATS-integration surfaces reviewed.

This is a contractual-access decision, not a claim that no private agreement or private technical interface can exist. WTTJ provides a contact route, so approval could change only after express prior written permission or a signed agreement grants the complete MVP use case and operational terms.

## Currently approved use

None for this MVP.

- WTTJ's candidate-site terms authorize on-screen viewing only for temporary personal consultation. They prohibit reproduction, distribution, or use of site content without WTTJ's express prior authorization. They also prohibit substantial extraction for commercial **or other** purposes, repeated/systematic extraction beyond normal private use, exploitation/distribution of visible information or databases, and software or manual collection without express prior written consent ([candidate-site terms](https://www.welcometothejungle.com/fr/pages/terms)).
- Those terms separately prohibit automated extraction/scraping and copying or downloading the site, content, or services. Their narrow crawler exception covers public search-engine operators only, solely to create public search indexes, and excludes caches and archives; this MVP is not that use ([candidate-site terms](https://www.welcometothejungle.com/fr/pages/terms)).
- WTTJ's public Solutions offer sells employer-facing recruitment functions: employer branding, publishing Job Listings, sourcing, matching, and ATS use. Customer rights are limited, non-exclusive, non-transferable, non-sublicensable, and for the customer's internal business use. This does not grant downstream redistribution of WTTJ's corpus ([Solutions pricing/offer](https://solutions.welcometothejungle.com/notre-offre), [Solutions general terms, sections 1-3 and 8](https://solutions.welcometothejungle.com/conditions-generales)).
- WTTJ's privacy material explains processing of candidate and recruiter data but supplies no content-reuse license. Privacy compliance therefore cannot substitute for Source authorization ([privacy hub](https://www.welcometothejungle.com/fr/pages/privacy-policy), [candidate privacy policy](https://www.welcometothejungle.com/fr/pages/privacy-policy-candidates)).

## Official integrations do not qualify

WTTJ documents employer/ATS integrations, but their direction and purpose differ from this MVP:

- Compatible ATS and multiposting partners send an employer's Job Listings **into** its WTTJ company page; applicants may then be redirected to the employer's career site ([compatible ATS partners](https://solutions.welcometothejungle.com/ats-compatibles)).
- Help documentation says Pro+ customers request an ATS integration so Job Listings from their recruitment tool publish automatically on their WTTJ page. WTTJ's technical team performs the integration ([connect an external ATS](https://help.welcometothejungle.com/connecter-votre-ats-externe)).
- Solutions terms define Job Listings as customer publications on the customer's company page and make service scope depend on a signed quote. They expose no general downstream API/feed or reuse grant to third-party aggregators ([Solutions general terms, sections 1-3](https://solutions.welcometothejungle.com/conditions-generales)).

These materials establish employer publishing connectivity, not licensed export of current WTTJ Job Listings for transformation, retention, mapping, deduplication, or display elsewhere.

## Permission-request path

A path to **ask** exists; permission itself does not.

- WTTJ's legal notice identifies publisher Coruscant SAS and gives `contact@wttj.co`, postal address, and phone ([legal notice](https://www.welcometothejungle.com/fr/pages/legal)).
- WTTJ exposes a Solutions contact/demo form and a help request form ([Solutions contact](https://solutions.welcometothejungle.com/contact), [help request](https://help.welcometothejungle.com/kb-tickets/new)).
- Candidate-site terms explicitly make prior authorization the condition for reproduction/use and prior **written** consent the condition for software or manual page collection ([candidate-site terms](https://www.welcometothejungle.com/fr/pages/terms)).

Before approval, obtain written terms from Coruscant SAS that expressly cover:

1. automated access method, credentials, fields, France coverage, quotas, and service levels;
2. rights to ingest, normalize/transform, geocode/map, compare/deduplicate, publicly display, and retain current Job Listings;
3. direct Source/application links, attribution/branding, and whether descriptions may be shown in full or excerpted;
4. freshness, expiry/deletion, correction, takedown, and post-termination retention rules;
5. non-commercial public use, caching/search indexing, security, privacy, and any onward-processing restrictions;
6. rights in employer-supplied content and WTTJ database/content, plus authority to grant them.

A generic sales reply, ATS customer subscription, public page, sitemap, or robots allowance is insufficient. Keep Source status unapproved until signed permission and usable technical access both exist.

## Prohibited or unsupported scraping

- Candidate-site terms expressly prohibit scraping, automated extraction, copying/downloading, repeated/systematic extraction beyond normal private use, and manual/software collection without prior written consent ([candidate-site terms](https://www.welcometothejungle.com/fr/pages/terms)).
- `robots.txt` disallows account/settings/user paths, query-based Job Listing search, and generally URLs containing query strings while publishing a sitemap. Robots directives govern crawler behavior, not content licensing; any technically reachable or sitemap-listed Job Listing remains subject to terms ([robots.txt](https://www.welcometothejungle.com/robots.txt), [sitemap index](https://www.welcometothejungle.com/sitemaps/index.xml.gz)).
- Public Job Listing pages and sitemap discovery therefore do not satisfy project policy requiring official feeds/APIs or explicitly permitted scraping.

## MVP consequence

Exclude WTTJ from ingestion and Source-count claims. Do not build a scraper or rely on undocumented endpoints. Keep WTTJ as a permission-gated future Source: contact publisher, present exact data flow and retention model, and require express written authorization plus supported access before adapter work.

## Primary official URLs

- https://www.welcometothejungle.com/fr/pages/terms
- https://www.welcometothejungle.com/robots.txt
- https://www.welcometothejungle.com/sitemaps/index.xml.gz
- https://www.welcometothejungle.com/fr/pages/legal
- https://www.welcometothejungle.com/fr/pages/privacy-policy
- https://www.welcometothejungle.com/fr/pages/privacy-policy-candidates
- https://solutions.welcometothejungle.com/notre-offre
- https://solutions.welcometothejungle.com/conditions-generales
- https://solutions.welcometothejungle.com/ats-compatibles
- https://help.welcometothejungle.com/connecter-votre-ats-externe
- https://solutions.welcometothejungle.com/contact
- https://help.welcometothejungle.com/kb-tickets/new
