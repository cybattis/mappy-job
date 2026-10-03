const opaqueIdentity = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,511}$/;
const publisherLabel = /^[\p{L}\p{N}][\p{L}\p{N} ._:-]*$/u;
const privateComponent = /(?:^|[ ._:-])(?:secret|password|passwd|token|authorization|bearer|credential|credentials|contact|email|mail|mailto|phone|telephone|tel|query[ ._:-]*url|api[ ._:-]*key|access[ ._:-]*key)(?:$|[ ._:-])/i;

export function isSafeSourceListingIdentity(sourceKey: string, value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  if (sourceKey !== "la-bonne-alternance") return opaqueIdentity.test(value);
  try {
    const parts: unknown = JSON.parse(value);
    // Require adapter's exact serialization: alternate JSON spellings must not create aliases.
    if (!Array.isArray(parts) || parts.length !== 2 || JSON.stringify(parts) !== value) return false;
    const [label, jobId]: unknown[] = parts;
    return typeof label === "string" && label.trim() === label && publisherLabel.test(label) &&
      typeof jobId === "string" && opaqueIdentity.test(jobId) &&
      !privateComponent.test(label) && !privateComponent.test(jobId);
  } catch {
    return false;
  }
}
