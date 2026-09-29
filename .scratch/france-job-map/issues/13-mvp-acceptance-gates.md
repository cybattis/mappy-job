# Define MVP Acceptance Gates

Type: grilling
Status: resolved
Blocked by: 05, 08, 10, 11, 12, 17, 18, 19, 20

## Question

Which measurable coverage, freshness, duplicate quality, geospatial accuracy, application-link validity, usability, accessibility, local performance, data minimization, backup, and operating-cost thresholds make the private local MVP implementation-ready and useful to its owner?

## Comments

## Answer (revised: map-first MVP)

MVP passes when one local app launch displays a France map with several clearly labeled sample Job Listings at distinct coordinates. Sample data may be bundled, deterministic, and explicitly marked synthetic; real Source credentials and ingestion are not prerequisites. No sample listing may be presented as a live or verified opening.

- Map markers and adjacent list show the same sample jobs. Selecting either focuses/highlights the corresponding item. Map pan/zoom and marker selection work on desktop and a 390 px viewport.
- Each item shows title, location, and a visible `Sample job` label. Location coordinates stay within the chosen France territory; displayed precision does not claim a verified street address.
- Map controls and list are keyboard usable with visible focus. List remains usable when basemap tiles fail; map shows a clear outage message. Reduced-motion preference and 200% zoom do not block the core journey.
- App serves locally on `127.0.0.1`; non-local Host/Origin requests fail. No Source credentials or paid services are needed for the sample map. Existing database/runtime checks may remain, but must not block the map demo.
- Owner opens the local app, sees sample markers, selects a job from map and list, and confirms the behavior at desktop and narrow width. Automated tests cover sample data and selection behavior; production build passes.

Not MVP gates: live Source sync, job freshness, HTTP link checks, application-link validity, lifecycle promotion, duplicate grouping, advanced search/filter/radius/ranking, 500k-row performance, backup restore, local corrections, or five real searches. Do not silently add these gates back. Keep basic outbound URL shape safety if links are later shown, but do not probe remote sites or claim that a link works.
