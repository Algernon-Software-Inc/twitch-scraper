import { join, sep } from "node:path";
import { telegramFromDescription } from "./telegram";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return value;
}

// The Selenium sidecar owns Twitch data when DATA_SOURCE=sidecar, so no app
// credentials are needed in that mode.
const dataSource = process.env.DATA_SOURCE === "sidecar" ? "sidecar" : "helix";
const clientId = dataSource === "helix" ? requireEnv("TWITCH_CLIENT_ID") : "";
const clientSecret = dataSource === "helix" ? requireEnv("TWITCH_CLIENT_SECRET") : "";
const sidecarUrl = process.env.SIDECAR_URL ?? "http://127.0.0.1:5000";
const port = Number(process.env.PORT ?? 3000);
const publicDir = join(import.meta.dir, "public");

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const GQL_URL = "https://gql.twitch.tv/gql";
const PUBLIC_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const SOCIAL_QUERY = "query($login:String!){user(login:$login){login channel{socialMedias{url name}}}}";

type Page<T> = { data: T[]; pagination?: { cursor?: string } };
type Category = { id: string; name: string };
type User = { id: string; description?: string };
type SocialResponse = {
  data?: { user?: { login?: string; channel?: { socialMedias?: { url?: string }[] } } };
};
type Stream = {
  user_id: string;
  user_login: string;
  user_name: string;
  viewer_count: number;
  language: string;
  title: string;
  started_at: string;
};

let token = { value: "", expiresAt: 0 };

async function refreshToken() {
  const res = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new HttpError(502, `Twitch rejected the client credentials (HTTP ${res.status}). Check TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in .env.`);
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in - 60) * 1000 };
}

async function helix<T>(path: string, params: Record<string, string | string[]>): Promise<Page<T>> {
  if (Date.now() >= token.expiresAt) await refreshToken();
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else query.set(key, value);
  }
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.twitch.tv/helix/${path}?${query}`, {
      headers: { "Client-Id": clientId, Authorization: `Bearer ${token.value}` },
    });
    // A token can be revoked before it expires: renew it once, then give up.
    if (res.status === 401 && attempt === 0) {
      await refreshToken();
      continue;
    }
    if (res.status === 429) {
      const reset = Number(res.headers.get("ratelimit-reset"));
      const seconds = reset ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : 60;
      throw new HttpError(429, `Twitch rate limit reached. Try again in ${seconds} seconds.`);
    }
    if (!res.ok) throw new HttpError(502, `Twitch answered HTTP ${res.status}.`);
    return (await res.json()) as Page<T>;
  }
}

async function descriptionsFor(ids: string[]): Promise<Map<string, string>> {
  const descriptions = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 100) {
    const page = await helix<User>("users", { id: unique.slice(i, i + 100) });
    for (const user of page.data) descriptions.set(user.id, user.description ?? "");
  }
  return descriptions;
}

async function socialTelegrams(logins: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const unique = [...new Set(logins.map((login) => login.toLowerCase()))];
  for (let i = 0; i < unique.length; i += 25) {
    const batch = unique.slice(i, i + 25);
    const res = await fetch(GQL_URL, {
      method: "POST",
      headers: {
        "Client-ID": PUBLIC_WEB_CLIENT_ID,
        "Content-Type": "application/json",
        "User-Agent": "twitch-scraper/1.0",
      },
      body: JSON.stringify(batch.map((login) => ({ query: SOCIAL_QUERY, variables: { login } }))),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Twitch GraphQL answered HTTP ${res.status}`);
    const body = (await res.json()) as SocialResponse[] | { errors?: { message?: string }[] };
    if (!Array.isArray(body)) throw new Error("Twitch GraphQL rejected the social-links batch.");
    for (const entry of body) {
      const user = entry.data?.user;
      if (!user?.login) continue;
      for (const social of user.channel?.socialMedias ?? []) {
        const link = telegramFromDescription(social.url);
        if (link) {
          found.set(user.login.toLowerCase(), link);
          break;
        }
      }
    }
  }
  return found;
}

async function proxyApi(url: URL): Promise<Response> {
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

async function api(url: URL): Promise<Response> {
  if (dataSource === "sidecar") return proxyApi(url);

  if (url.pathname === "/api/categories") {
    const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    const page = query
      ? await helix<Category>("search/categories", { query, first: "20" })
      : await helix<Category>("games/top", { first: "30" });
    return Response.json(page.data.map(({ id, name }) => ({ id, name })));
  }

  if (url.pathname === "/api/streams") {
    const gameId = url.searchParams.get("game_id") ?? "";
    const after = url.searchParams.get("after");
    if (!/^\d+$/.test(gameId)) throw new HttpError(400, "game_id must be a numeric Twitch category id.");
    if (after !== null && !/^[\w+/=-]{1,1000}$/.test(after)) throw new HttpError(400, "after is not a Twitch cursor.");
    const params: Record<string, string> = { game_id: gameId, first: "100" };
    if (after) params.after = after;
    const page = await helix<Stream>("streams", params);

    let descriptions = new Map<string, string>();
    try {
      descriptions = await descriptionsFor(page.data.map((s) => s.user_id));
    } catch (error) {
      // A missing description should not retract the stream list.
      console.error("Could not fetch channel descriptions:", error);
    }

    const telegrams = new Map<string, string>();
    for (const stream of page.data) {
      const link = telegramFromDescription(descriptions.get(stream.user_id));
      if (link) telegrams.set(stream.user_login, link);
    }
    const missing = page.data.map((s) => s.user_login).filter((login) => !telegrams.has(login));
    if (missing.length) {
      try {
        const socials = await socialTelegrams(missing);
        for (const [login, link] of socials) telegrams.set(login, link);
      } catch (error) {
        console.error("Could not fetch channel social links:", error);
      }
    }

    return Response.json({
      streams: page.data.map((s) => ({
        id: s.user_id,
        login: s.user_login,
        name: s.user_name,
        viewers: s.viewer_count,
        language: s.language,
        title: s.title,
        startedAt: s.started_at,
        telegram: telegrams.get(s.user_login) ?? null,
      })),
      cursor: page.pagination?.cursor ?? null,
    });
  }

  throw new HttpError(404, "Unknown API route.");
}

async function serveStatic(pathname: string): Promise<Response> {
  const path = join(publicDir, pathname === "/" ? "index.html" : pathname);
  const file = Bun.file(path);
  if (!path.startsWith(publicDir + sep) || !(await file.exists())) return new Response("Not found", { status: 404 });
  return new Response(file);
}

Bun.serve({
  port,
  // A six-language Selenium batch can take ~25s; Bun defaults to a 10s idle timeout.
  idleTimeout: 180,
  // The server holds your Twitch secret and app token, so it only answers this machine.
  hostname: "127.0.0.1",
  async fetch(req) {
    if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const url = new URL(req.url);
    try {
      return url.pathname.startsWith("/api/") ? await api(url) : await serveStatic(url.pathname);
    } catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
      console.error(error);
      return Response.json({ error: "Could not reach Twitch. Check your connection and try again." }, { status: 502 });
    }
  },
});

console.log(`Dashboard running at http://127.0.0.1:${port} (source: ${dataSource})`);
