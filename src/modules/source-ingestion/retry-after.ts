export function retryHintSeconds(value: string | null): number | undefined {
  if (!value) return undefined;
  if (value.length > 128) return Infinity;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? seconds : Infinity;
  }
  const milliseconds = Date.parse(value) - Date.now();
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds / 1_000) : undefined;
}
