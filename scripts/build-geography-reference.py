#!/usr/bin/env python3
"""Build the pinned compact geography reference from official public data.

Requires Python 3 and Docker. Uses only a disposable PostGIS container for the
six official commune polygons without a chef-lieu point; never selects app DB.
"""
import csv
import datetime
import gzip
import hashlib
import io
import json
import pathlib
import subprocess
import time
import urllib.parse
import urllib.request
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "src/modules/geography/data"
sources = []


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        raw = response.read(64 * 1024 * 1024 + 1)
    if len(raw) > 64 * 1024 * 1024:
        raise ValueError("Reference response exceeds bound")
    sources.append({"url": url, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
    return raw


def wfs(layer, start=0, count=5000, sort=None, where=None):
    parameters = {"service": "WFS", "version": "2.0.0", "request": "GetFeature",
                  "typeNames": "ADMINEXPRESS-COG.2026:" + layer,
                  "outputFormat": "application/json", "srsName": "EPSG:4326",
                  "count": str(count), "startIndex": str(start)}
    if sort:
        parameters["sortBy"] = sort
    if where:
        parameters["CQL_FILTER"] = where
    return json.loads(fetch("https://data.geopf.fr/wfs/ows?" + urllib.parse.urlencode(parameters)))


def rows(raw, delimiter=",", encoding="utf-8-sig"):
    return list(csv.DictReader(io.StringIO(raw.decode(encoding)), delimiter=delimiter))


def main():
    base = "https://www.insee.fr/fr/statistiques/fichier/8740222/"
    cog = rows(fetch(base + "v_commune_2026.csv"))
    departments = rows(fetch(base + "v_departement_2026.csv"))
    regions = rows(fetch(base + "v_region_2026.csv"))
    communes = {row["COM"]: row for row in cog if row["TYPECOM"] in ("COM", "ARM")}
    points = {}
    ignored = []
    for layer, identity in (("chef_lieu_de_commune", "code_insee_de_la_commune"),
                            ("chef_lieu_d_arrondissement_municipal", "code_insee_de_l_arrondissement_municipal")):
        start = 0
        while True:
            page = wfs(layer, start, sort=identity)
            for feature in page["features"]:
                code = feature["properties"][identity]
                if code not in communes:
                    ignored.append(code)
                    continue
                geometry = feature["geometry"]
                if geometry["type"] != "Point" or code in points:
                    raise ValueError("Invalid/duplicate official representative point")
                points[code] = (geometry["coordinates"][:2], "ign-chef-lieu")
            start += len(page["features"])
            if start >= int(page["numberMatched"]):
                break
            if not page["features"]:
                raise ValueError("Incomplete WFS page")
    missing = sorted(set(communes) - set(points))
    if missing != ["55039", "55050", "55139", "55189", "55239", "55307"]:
        raise ValueError("Unexpected reference coverage gap: " + repr(missing))
    container = "mappy-reference-" + uuid.uuid4().hex
    try:
        subprocess.run(["docker", "run", "-d", "--rm", "--name", container,
                        "-e", "POSTGRES_PASSWORD=reference-test-password",
                        "postgis/postgis:16-3.4-alpine"], check=True, capture_output=True)
        for _ in range(120):
            if subprocess.run(["docker", "exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                              capture_output=True).returncode == 0:
                break
            time.sleep(0.25)
        else:
            raise RuntimeError("Disposable PostGIS did not start")
        for code in missing:
            page = wfs("commune", count=2, where="code_insee='" + code + "'")
            if len(page["features"]) != 1:
                raise ValueError("Missing official polygon " + code)
            geometry = json.dumps(page["features"][0]["geometry"]).replace("'", "''")
            statement = "select ST_AsGeoJSON(ST_PointOnSurface(ST_SetSRID(ST_GeomFromGeoJSON('" + geometry + "'),4326)));"
            result = subprocess.run(["docker", "exec", "-i", container, "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1"],
                                    input=statement, text=True, check=True, capture_output=True)
            points[code] = (json.loads(result.stdout)["coordinates"], "ign-polygon-point-on-surface")
    finally:
        subprocess.run(["docker", "stop", "-t", "1", container], capture_output=True)
    postal_metadata_url = "https://data.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal"
    postal_metadata = json.loads(fetch(postal_metadata_url))
    postal_updated_at = postal_metadata["dataUpdatedAt"]
    postal_date = datetime.datetime.fromisoformat(postal_updated_at.replace("Z", "+00:00")).date().isoformat()
    postal = rows(fetch(postal_metadata_url + "/raw"), ";", "iso-8859-1")
    if json.loads(fetch(postal_metadata_url))["dataUpdatedAt"] != postal_updated_at:
        raise ValueError("Postal data changed during reference download; rebuild from a stable edition")
    pairs = sorted({(row["#Code_commune_INSEE"], row["Code_postal"]) for row in postal
                    if row["#Code_commune_INSEE"] in communes})
    records = []
    for code, row in sorted(communes.items()):
        parent = communes.get(row.get("COMPARENT"), row)
        longitude, latitude = points[code][0]
        if not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
            raise ValueError("Invalid coordinate order")
        records.append({"code": code, "name": row["LIBELLE"], "departmentCode": row["DEP"] or parent["DEP"],
                        "regionCode": row["REG"] or parent["REG"], "longitude": longitude, "latitude": latitude,
                        "pointMethod": points[code][1], "parentCode": row.get("COMPARENT") or None})
    if len(records) != 34920:
        raise ValueError("Unexpected COG2026 commune count")
    overseas = {prefix: sum(row["code"].startswith(prefix) for row in records)
                for prefix in ("971", "972", "973", "974", "976")}
    if overseas != {"971": 32, "972": 34, "973": 22, "974": 24, "976": 17}:
        raise ValueError("Incomplete overseas coverage")
    payload = {"communes": records, "postalPairs": pairs,
               "departments": [{"code": r["DEP"], "name": r["LIBELLE"], "regionCode": r["REG"]} for r in departments],
               "regions": [{"code": r["REG"], "name": r["LIBELLE"]} for r in regions]}
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    payload_hash = hashlib.sha256(raw).hexdigest()
    manifest = {"version": "cog-2026-postal-" + postal_date + "-adminexpress-cog-2026-v1-" + payload_hash[:12], "transformationVersion": "geography-v1",
                "postalDataUpdatedAt": postal_updated_at,
                "retrievedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "sources": sources,
                "communes": len(records), "postalPairs": len(pairs), "overseas": overseas,
                "ignoredIgnIdentities": sorted(set(ignored)), "polygonRepresentativePoints": missing,
                "payloadSha256": payload_hash,
                "attribution": "INSEE COG 2026; La Poste postal mappings " + postal_date + "; IGN ADMIN EXPRESS COG 2026. Commune points are approximate."}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "france-2026.json.gz").write_bytes(gzip.compress(raw, mtime=0))
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print("Built", len(records), "communes,", len(pairs), "postal pairs; all five overseas departments covered")


if __name__ == "__main__":
    main()
