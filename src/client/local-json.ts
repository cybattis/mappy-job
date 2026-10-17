export async function localJson<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    signal,
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      typeof result.error === "string" && result.error.length <= 200
        ? result.error
        : "Local action unavailable",
    );
  return result as T;
}
