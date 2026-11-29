// Plumbing shared by the /api route handlers.

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function proxyToSidecar(url: URL): Promise<Response> {
  const sidecarUrl = process.env.SIDECAR_URL ?? "http://127.0.0.1:5000";
  let res: Response;
  try {
    res = await fetch(new URL(url.pathname + url.search, sidecarUrl));
  } catch {
    throw new HttpError(502, `Could not reach the Selenium sidecar at ${sidecarUrl}. Start it with "python sidecar/app.py".`);
  }
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" },
  });
}

async function respond(helix: (url: URL) => Promise<Response>, url: URL): Promise<Response> {
  try {
    return await helix(url);
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Could not reach Twitch. Check your connection and try again." }, { status: 502 });
  }
}

// Wraps a Helix handler as a GET route. The Selenium sidecar owns Twitch data
// when DATA_SOURCE=sidecar, so that mode forwards the request and needs no app credentials.
export function route(helix: (url: URL) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    return process.env.DATA_SOURCE === "sidecar" ? proxyToSidecar(url) : respond(helix, url);
  };
}

// Bypasses the sidecar: for endpoints the sidecar does not implement.
export function directRoute(handler: (url: URL) => Promise<Response>) {
  return async (request: Request): Promise<Response> => respond(handler, new URL(request.url));
}
