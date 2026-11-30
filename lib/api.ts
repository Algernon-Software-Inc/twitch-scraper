// Browser-side access to this app's /api routes.

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// An aborted request rethrows as-is so callers can tell it from a network failure.
export async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { signal, cache: "no-store" });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Could not reach the dashboard server. Check your connection and try again.");
  }
  if (res.status === 401) window.location.assign("/login");
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The request failed (HTTP ${res.status}).`);
  return body as T;
}
