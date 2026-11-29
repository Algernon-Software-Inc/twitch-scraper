import { HttpError } from "./route";
import { telegramFromDescription } from "./telegram";
import type { Category, Stream } from "./types";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new HttpError(500, `Missing ${name}. Set it in .env (see .env.example) or in the Vercel project's Environment Variables.`);
  }
  return value;
}

const GQL_URL = "https://gql.twitch.tv/gql";
const PUBLIC_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const SOCIAL_QUERY = "query($login:String!){user(login:$login){login channel{socialMedias{url name}}}}";

type Page<T> = { data: T[]; pagination?: { cursor?: string } };
type User = { id: string; description?: string };
type SocialResponse = {
  data?: { user?: { login?: string; channel?: { socialMedias?: { url?: string }[] } } };
};
type HelixStream = {
  user_id: string;
  user_login: string;
  user_name: string;
  viewer_count: number;
  language: string;
  title: string;
  started_at: string;
};

// Kept per server instance; a cold start just fetches a new token.
let token = { value: "", expiresAt: 0 };

async function refreshToken() {
  const res = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: requireEnv("TWITCH_CLIENT_ID"),
      client_secret: requireEnv("TWITCH_CLIENT_SECRET"),
      grant_type: "client_credentials",
    }),
  });
  if (!res.ok) {
    throw new HttpError(
      502,
      `Twitch rejected the client credentials (HTTP ${res.status}). Check TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET (.env locally, Environment Variables on Vercel).`,
    );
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
      headers: { "Client-Id": requireEnv("TWITCH_CLIENT_ID"), Authorization: `Bearer ${token.value}` },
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

export async function categories(url: URL): Promise<Response> {
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const page = query
    ? await helix<Category>("search/categories", { query, first: "20" })
    : await helix<Category>("games/top", { first: "30" });
  return Response.json(page.data.map(({ id, name }) => ({ id, name })));
}

export async function streams(url: URL): Promise<Response> {
  const gameId = url.searchParams.get("game_id") ?? "";
  const after = url.searchParams.get("after");
  if (!/^\d+$/.test(gameId)) throw new HttpError(400, "game_id must be a numeric Twitch category id.");
  if (after !== null && !/^[\w+/=-]{1,1000}$/.test(after)) throw new HttpError(400, "after is not a Twitch cursor.");
  const params: Record<string, string> = { game_id: gameId, first: "100" };
  if (after) params.after = after;
  const page = await helix<HelixStream>("streams", params);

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
    streams: page.data.map(
      (s): Stream => ({
        id: s.user_id,
        login: s.user_login,
        name: s.user_name,
        viewers: s.viewer_count,
        language: s.language,
        title: s.title,
        startedAt: s.started_at,
        telegram: telegrams.get(s.user_login) ?? null,
      }),
    ),
    cursor: page.pagination?.cursor ?? null,
  });
}
