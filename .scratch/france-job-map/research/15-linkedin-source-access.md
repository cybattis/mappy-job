# LinkedIn Source Access

Research date: 2026-09-26

## Decision

**Do not approve LinkedIn as an MVP Source.** LinkedIn documents no self-service Job Listing read/search API, downloadable feed, licensed dataset, or standard Talent Solutions integration that authorizes this product to ingest LinkedIn's current French Job Listings and then transform, map, deduplicate, retain, display, and link them.

LinkedIn's documented Talent products serve hiring-system workflows: approved ATS/job-distributor partners send Job Listings **to LinkedIn**, receive applications, or synchronize recruiter/candidate workflow data. They do not expose LinkedIn's marketplace inventory for third-party job-search aggregation. Open developer permissions cover sign-in identity and member social posting, not jobs.

A permission-request path exists, but it is not current permission:

1. Apply through the LinkedIn Talent Solutions partner form and ask for a bespoke, signed agreement expressly covering inbound Job Listing retrieval plus every intended use and retention rule. Published integration choices do not promise this scope, and LinkedIn says it cannot promise an agreement.
2. For crawling, email `whitelist-crawl@linkedin.com`. Default crawling permission is limited to public-search-engine indexing; this MVP's transformed map, deduplication, retention, and third-party aggregation need separate written approval for alternative use. Do not build or launch on an unanswered request.

Public visibility, account-free Job Listing pages, search-engine indexing, or a robots rule do not grant reuse rights. Until LinkedIn supplies written permission and a supported delivery channel covering the complete MVP lifecycle, exclude LinkedIn.

## Access matrix

| Route | What LinkedIn officially offers | Fit for MVP | Decision |
|---|---|---|---|
| Open developer permissions | OpenID Connect `profile`/`email`; `w_member_social` sharing | No Job Listing read/search scope | **Unavailable** |
| Job Posting API | Approved clients, ATS systems, and job distributors post Basic or Promoted Job Listings to LinkedIn for customers | Direction is partner to LinkedIn; not LinkedIn inventory retrieval. New Job Posting API partnerships are not accepted directly; docs point applicants to Apply Connect | **Wrong direction; unavailable for ingestion** |
| Apply Connect | ATS posts customers' Job Listings to LinkedIn, receives applications, and returns application status | Hiring workflow, not public inventory feed | **Wrong product** |
| Premium Job Posting | Approved partners post premium Job Listings for LinkedIn Recruiter customers | Publishing only; partnership and signed API agreement required | **Wrong product** |
| Recruiter System Connect | Approved ATS partners synchronize candidate/requisition/application workflow with LinkedIn Recruiter | Recruiter/ATS workflow; not public Job Listing aggregation | **Wrong product** |
| Talent Solutions partner application | Application form accepts ATS, CRM, Job Board, Job Distributor, or Other and offers RSC, Apply Connect, Job Postings, Apply with LinkedIn | Real request path, but listed products do not grant inbound inventory use; approval and agreement uncertain | **Ask only for bespoke written scope; no present authorization** |
| Crawling permission | Email application; approved crawling defaults to search indexing in a public search engine | Alternative use/display requires separate approval; permission revocable; deletion/accounting duties possible | **Ask for explicit alternative-use permission; no present authorization** |
| Public pages / robots | Selected search bots receive path-specific rules; robots notice says automation without express permission is prohibited | Robots directives are access signals, not content license; job/search paths are broadly disallowed for named search bots | **Not permission** |
| Scraping or unofficial APIs | None authorized absent express written permission | Conflicts with LinkedIn agreements and cannot meet permission-gated Source policy | **Prohibited/unsupported** |

## Currently approved use

No currently approved route found for this MVP.

LinkedIn's [Getting Access to LinkedIn APIs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access) says most permissions require explicit approval and lists all open permissions: authenticated member name/headline/photo, email, and posting/commenting/liking on behalf of a member. No jobs permission appears. Talent access is through listed partner programs, none described as retrieving LinkedIn's public Job Listing corpus.

The [Job Posting API overview](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) defines its purpose as enabling authorized clients, ATS systems, and job distributors to post Job Listings directly to LinkedIn for customers. It says use is restricted to approved developers meeting criteria and signing an API agreement with data restrictions. It also states LinkedIn is not accepting new Job Posting API partnerships and directs applicants to Apply Connect. Basic-job aggregation **onto LinkedIn** does not authorize reverse export from LinkedIn.

[Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview) likewise sends customer Job Listings from an ATS to LinkedIn, receives applications into that ATS, and sends application status back. [Premium Job Posting](https://learn.microsoft.com/en-us/linkedin/talent/premium-job-posting) enables authorized third parties to post premium Job Listings for customers with job slots. [Recruiter System Connect](https://learn.microsoft.com/en-us/linkedin/talent/recruiter-system-connect/recruiter-system-connect) synchronizes ATS candidate and recruiting workflow data. None documents general read access to current LinkedIn Job Listings.

Even if some API access were granted, generic [LinkedIn API Terms](https://www.linkedin.com/legal/l/api-terms-of-use) do not independently authorize this design. They require use to stay within granted APIs and documentation; prohibit accessing, storing, displaying, or transferring LinkedIn content obtained by scraping/crawling outside official APIs; prohibit combining API content with other LinkedIn content; restrict aggregated search where LinkedIn attribution is obscured; and generally prohibit storage, including transformed information, unless expressly allowed. A signed partner agreement would need to control and expressly cover ingestion, normalization, geocoding/mapping, cross-Source deduplication, public display, Source links, freshness reconciliation, retention, and deletion.

## Permission-request paths

### Talent Solutions partnership

The [Talent Solutions partner application](https://business.linkedin.com/hire/ats-partners/partner-application) is an official contact path. It accepts company types including Job Board and Job Distributor, asks which published integration is requested, and warns that inquiry volume causes delays and LinkedIn cannot promise a formal agreement. This creates an application route, not permission.

Ask LinkedIn in writing whether it will provide a supported read feed/API or licensed dataset for current French Job Listings and contractually authorize:

- nationwide collection and recurring freshness/deletion reconciliation;
- storage and retention of current records;
- normalization, geocoding, mapping, and derived fields;
- cross-Source duplicate detection and grouped display;
- public list/detail display with LinkedIn attribution and outbound links;
- treatment of closed/removed Job Listings and deletion timing;
- non-commercial MVP operation, quotas, branding, audit, and termination duties.

Approval for Job Posting, Apply Connect, RSC, or another named integration alone does not answer those questions.

### Crawling whitelist

LinkedIn's [robots.txt](https://www.linkedin.com/robots.txt) says automated access without express permission is strictly prohibited, gives `whitelist-crawl@linkedin.com` as the application address, and makes permitted crawling subject to its crawling terms. Named search bots are explicitly disallowed from multiple job/search paths, including `/jobs?runSearch*`, `/jobs-guest/`, `/jsearch*`, and `/api/jobPostings/jobs*`.

The [Crawling Terms](https://www.linkedin.com/legal/crawling-terms) say automated crawling without express permission is prohibited and limit approved collection to authorized paths. Collected data may be used solely for search indexing displayed in a publicly available Internet search engine unless LinkedIn separately approves alternative usage and display. They also prohibit bulk transfer and competitive use, allow revocation at any time, and require destruction on written request. Therefore whitelist approval must expressly name this MVP's non-search-engine transformation, map, deduplication, display, link, and retention uses. Generic crawl approval would not qualify.

## Prohibited or unsupported scraping

- [LinkedIn Jobs Terms](https://www.linkedin.com/legal/jobs-terms-conditions) prohibit automated scraping/data extraction to access, modify, download, query, or collect LinkedIn information unless LinkedIn expressly authorizes it in writing. They separately prohibit copying, modifying, or creating derivative works of LinkedIn Jobs absent express written authorization.
- [LinkedIn API Terms](https://www.linkedin.com/legal/l/api-terms-of-use) prohibit applications from accessing, storing, displaying, or transferring content obtained through scraping, crawling, spidering, or other access outside official APIs, including content obtained indirectly from third parties.
- [LinkedIn User Agreement](https://www.linkedin.com/legal/user-agreement) governs visitors as well as members and includes Job Listings within LinkedIn content. Public availability does not convey the poster's or LinkedIn's rights to this MVP.
- [robots.txt](https://www.linkedin.com/robots.txt) opens with an express-permission requirement. `Allow` entries for particular bots or paths cannot replace that permission or grant rights to transform, retain, and republish content.

Do not use guest endpoints, browser automation, undocumented Voyager/internal APIs, proxy vendors, search-result snippets, or a third-party scraped dataset. None supplies official authorization or the lifecycle rights this Source policy requires.

## Practical gate

LinkedIn becomes an approved Source only after all three exist:

1. Written LinkedIn approval or signed agreement naming this product and full intended data lifecycle.
2. Supported API/feed/dataset or specifically whitelisted crawl scope that supplies current French Job Listings.
3. Documented attribution, freshness, removal, retention, transformation, deduplication, display, linking, quota, and termination rules compatible with MVP behavior.

Until then: no ingestion, no prototype scraping, and no LinkedIn-derived records in canonical storage. Ordinary outbound links manually supplied from another independently authorized Source do not turn LinkedIn into a Source and need separate destination-policy review.

## Primary official sources

- [Getting Access to LinkedIn APIs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access)
- [Job Posting API overview](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview)
- [Apply Connect overview](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview)
- [Premium Job Posting](https://learn.microsoft.com/en-us/linkedin/talent/premium-job-posting)
- [Recruiter System Connect overview](https://learn.microsoft.com/en-us/linkedin/talent/recruiter-system-connect/recruiter-system-connect)
- [Talent Solutions partner application](https://business.linkedin.com/hire/ats-partners/partner-application)
- [LinkedIn API Terms of Use](https://www.linkedin.com/legal/l/api-terms-of-use)
- [LinkedIn User Agreement](https://www.linkedin.com/legal/user-agreement)
- [LinkedIn Jobs Terms and Conditions](https://www.linkedin.com/legal/jobs-terms-conditions)
- [LinkedIn robots.txt](https://www.linkedin.com/robots.txt)
- [LinkedIn Crawling Terms and Conditions](https://www.linkedin.com/legal/crawling-terms)
