import { cp, mkdir, access } from "node:fs/promises";
import { resolve } from "node:path";

// Reference bundles remain backend assets. Never publish Source/geocoder cache.
for (const module of ["geography", "search"]) {
  const source = resolve("src/modules", module, "data");
  try { await access(source); } catch { continue; }
  const destination = resolve("dist/modules", module, "data");
  await mkdir(destination, { recursive: true });
  await cp(source, destination, { recursive: true });
}
