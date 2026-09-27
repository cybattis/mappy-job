# Identify France Location Data

Type: research
Status: resolved
Blocked by: none

## Question

Which authoritative French geographic datasets and geocoding services support commune, postal-code, department, region, radius, and precision-aware mapping at MVP scale, under what limits and reuse terms?

## Comments

- Research artifact: [France location data for Job Map MVP](../research/03-france-location-data.md). Decision: import versioned COG, La Poste postal mappings, and ADMIN EXPRESS COG locally; use IGN Geoplateforme/BAN for geocoding and PostGIS for precision-aware radius search.
