# Identify Local MVP Basemap

Type: research
Status: resolved
Blocked by: none

## Question

Which current map tiles or styles can a private local France-focused MVP use with MapLibre under documented access, attribution, quota, caching, privacy, and territorial-coverage terms without operating its own tile infrastructure?

## Answer

Use IGN Geoplateforme PLAN.IGN vector tiles and IGN's public Style Specification v8 `standard.json` as MVP basemap. It works natively in MapLibre, needs no current account or API key, has no published numeric TMS quota, honors browser caching headers, and exposes data for metropolitan France plus Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte. Show persistent IGN/PLAN IGN attribution and recheck dataset metadata/licence wording during implementation. Treat it as an external network dependency: tile requests reveal IP, viewed cells, and HTTP metadata to IGN.

Keep OSM Standard raster tiles as configurable emergency fallback only for private, low-volume interactive use. Its official policy requires exact HTTPS URL, visible OSM attribution, Referer, at least seven-day/header-driven caching, and prohibits bulk/prefetch/offline use; service is best-effort and may block without notice. MapTiler Cloud remains later option but adds account/API key, plan quotas, attribution/logo, and another data processor.

Full primary-source research: [21-local-basemap.md](../research/21-local-basemap.md).

## Comments

- 2026-09-27: Claimed and researched. Nested research delegation unavailable at runtime, so primary-source research completed directly.
- 2026-09-27: Live z10 PLAN.IGN PBF requests returned HTTP 200 for metropolitan France and each required DROM; responses advertised 21-day private browser caching. This verifies service presence, not exhaustive cartographic completeness.
