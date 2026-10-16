# Job Discovery

Job Discovery covers how individual job seekers find currently available opportunities in France across approved external sources.

## Language

**Job Seeker**:
An individual looking for employment opportunities.
_Avoid_: Candidate, applicant, user

**Employment Opportunity**:
An underlying role that may be represented by one or more Job Listings from different Sources.
_Avoid_: Job, position

**Job Listing**:
A Source-published description of one Employment Opportunity with a destination where a Job Seeker can apply.
_Avoid_: Offer, posting

**Possible Duplicate**:
A pair or set of Job Listings with similar evidence but no shared stable identity strong enough to establish one Employment Opportunity.
_Avoid_: Duplicate, probable match

**Available Job Listing**:
A visible Job Listing that its Source presents as open, remains current under the Source freshness policy, retains a permitted application destination, and has no active suppression. A validated France Travail observation may remain current for 24 hours after observation even when its import has incomplete coverage; incomplete coverage must be disclosed.
_Avoid_: Active job, live job

France Travail live collection currently fetches only listings published yesterday, bounded by Europe/Paris midnights, under the owner's 2026-10-16 override. A fully collected day is complete for that incremental scope, without advancing nationwide reconciliation or its checkpoint, refreshing omitted records, or authorizing withdrawals from absence. Application-link checks that cannot complete leave the observed listing pending and suppressed; successful checks remain publishable.

**Stale Job Listing**:
A hidden Job Listing whose freshness evidence has expired under its Source policy. For France Travail, freshness follows the last validated observation; a partial import does not renew missing or rejected listings or prove complete Source reconciliation.
_Avoid_: Old job, expired job

**Withdrawn Job Listing**:
A hidden Job Listing that its Source closed, expired, deleted, or omitted from a successful complete reconciliation.
_Avoid_: Removed job, deleted job

**Suppressed Job Listing**:
A hidden Job Listing withheld despite Source availability because of safety, legal, privacy, discrimination, destination, or Source-control concerns.
_Avoid_: Blocked job, banned job

**Source**:
An external website, API, or feed authorized to supply Job Listings directly to the product.
_Avoid_: Provider, job board, website

**Upstream Publisher**:
An origin identified by a Source for a Job Listing that the Source republishes. It is not a Source unless separately integrated and authorized.
_Avoid_: Source, provider, partner

**Occupation Category**:
An optional normalized classification of work that complements free-text search without replacing it.
_Avoid_: Work field, sector, job type

**Work-Location Mode**:
How an Employment Opportunity relates work to a workplace: on-site, hybrid, fully remote, or unspecified.
_Avoid_: Remote status, workplace type

**Fully Remote Job Listing**:
A Job Listing for an Employment Opportunity that requires no attendance at a specific workplace.
_Avoid_: Remote job, work-from-home job

**Search Anchor**:
A point from which a geographic radius is measured, selected either as a commune/postal-code pair with INSEE commune identity or explicitly from map center.
_Avoid_: Location, place, postcode

**Location Precision**:
The granularity supported by Source location evidence, from an explicit workplace point through administrative-area or unknown location.
_Avoid_: Accuracy, geocoder score
