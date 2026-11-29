import { HttpError } from "./route";
import { extractContacts, type ContactSource } from "./contacts";
import { matchSponsors } from "./sponsors";
import { telegramFromDescription } from "./telegram";
import type { Category, Contact, Sponsor, Stream } from "./types";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new HttpError(500, `Missing ${name}. Set it in .env (see .env.example) or in the Vercel project's Environment Variables.`);
  }
  return value;
}

const GQL_URL = "https://gql.twitch.tv/gql";
const PUBLIC_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const CHANNEL_QUERY = `query($login:String!){user(login:$login){login description followers{totalCount} channel{socialMedias{name title url}} panels{... on DefaultPanel{title description linkURL imageURL}}}}`;

type Page<T> = { data: T[]; pagination?: { cursor?: string } };
type User = { id: string; description?: string };
type ProfileUser = { id: string; login: string; display_name: string; description?: string; created_at?: string; profile_image_url?: string };
type Social = { name?: string | null; title?: string | null; url?: string | null };
type Panel = { title?: string | null; description?: string | null; linkURL?: string | null; imageURL?: string | null };
type ChannelResponse = {
  data?: {
    user?: {
      login?: string;
      description?: string;
      followers?: { totalCount?: number };
      channel?: { socialMedias?: Social[] };
      panels?: Panel[];
    };
  };
};
type HelixStream = {
  user_id: string;
  user_login: string;
  user_name: string;
  viewer_count: number;
  language: string;
  title: string;
  tags?: string[];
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

type Enrichment = {
  telegram: string | null;
  followers: number | null;
  description: string | null;
  socials: Social[];
  panels: Panel[];
  sources: ContactSource[];
};

// Channel metadata changes slowly; reuse it across page loads, refreshes and lookups.
const ENRICHMENT_TTL = 10 * 60_000;
const ENRICHMENT_LIMIT = 5000;
const BATCH_SIZE = 25;
const enrichmentCache = new Map<string, { expiresAt: number; value: Enrichment }>();

function cachedEnrichment(login: string): Enrichment | undefined {
  const hit = enrichmentCache.get(login);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    enrichmentCache.delete(login);
    return undefined;
  }
  return hit.value;
}

function rememberEnrichment(login: string, value: Enrichment) {
  if (enrichmentCache.size >= ENRICHMENT_LIMIT) {
    const oldest = enrichmentCache.keys().next().value;
    if (oldest) enrichmentCache.delete(oldest);
  }
  enrichmentCache.set(login, { expiresAt: Date.now() + ENRICHMENT_TTL, value });
}

// Prefer a normal channel link over a ?direct message link for the Telegram column.
function telegramFromContacts(contacts: readonly Contact[]): string | null {
  const links = contacts.filter((contact) => contact.kind === "telegram");
  return (links.find((contact) => !contact.direct) ?? links[0])?.value ?? null;
}

async function fetchChannelBatch(logins: string[]): Promise<ChannelResponse[]> {
  const res = await fetch(GQL_URL, {
    method: "POST",
    headers: {
      "Client-ID": PUBLIC_WEB_CLIENT_ID,
      "Content-Type": "application/json",
      "User-Agent": "twitch-scraper/1.0",
    },
    body: JSON.stringify(logins.map((login) => ({ query: CHANNEL_QUERY, variables: { login } }))),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Twitch GraphQL answered HTTP ${res.status}`);
  const body = (await res.json()) as ChannelResponse[] | { errors?: { message?: string }[] };
  if (!Array.isArray(body)) throw new Error("Twitch GraphQL rejected the channel batch.");
  return body;
}

async function channelExtras(logins: string[]): Promise<Map<string, Enrichment>> {
  const found = new Map<string, Enrichment>();
  const missing: string[] = [];
  for (const login of new Set(logins.map((login) => login.toLowerCase()))) {
    const cached = cachedEnrichment(login);
    if (cached) found.set(login, cached);
    else missing.push(login);
  }
  if (!missing.length) return found;

  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += BATCH_SIZE) batches.push(missing.slice(i, i + BATCH_SIZE));
  const results = await Promise.allSettled(batches.map(fetchChannelBatch));
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Could not enrich a channel batch:", result.reason);
      continue;
    }
    for (const entry of result.value) {
      const user = entry.data?.user;
      if (!user?.login) continue;
      const sources: ContactSource[] = [];
      if (user.description) sources.push({ text: user.description, website: true });
      const socials = user.channel?.socialMedias ?? [];
      for (const social of socials) {
        if (social.url) sources.push({ text: social.url, label: social.title ?? social.name ?? null });
      }
      const panels = user.panels ?? [];
      for (const panel of panels) {
        const text = [panel.title, panel.description, panel.linkURL, panel.imageURL]
          .filter((part): part is string => Boolean(part))
          .join("\n");
        if (text) sources.push({ text });
      }
      const contacts = extractContacts(sources);
      const enrichment: Enrichment = {
        telegram: telegramFromContacts(contacts),
        followers: user.followers?.totalCount ?? null,
        description: user.description ?? null,
        socials,
        panels,
        sources,
      };
      found.set(user.login.toLowerCase(), enrichment);
      rememberEnrichment(user.login.toLowerCase(), enrichment);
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

type Listed = {
  id: string;
  login: string;
  name: string;
  viewers: number;
  language: string | null;
  title: string;
  startedAt: string | null;
  tags?: string[];
  live: boolean;
};

// Adds followers, contacts and sponsors to a page of channels, live or not.
async function enrich(items: Listed[]): Promise<Stream[]> {
  let extras = new Map<string, Enrichment>();
  try {
    extras = await channelExtras(items.map((s) => s.login));
  } catch (error) {
    console.error("Could not fetch channel followers and social links:", error);
  }

  // Helix descriptions are only a fallback for when Twitch's GraphQL is unavailable.
  let descriptions = new Map<string, string>();
  if (!extras.size) {
    try {
      descriptions = await descriptionsFor(items.map((s) => s.id));
    } catch (error) {
      console.error("Could not fetch channel descriptions:", error);
    }
  }

  return items.map((s): Stream => {
    const extra = extras.get(s.login.toLowerCase());
    const description = extra?.description ?? descriptions.get(s.id);
    const sources = [...(extra?.sources ?? [])];
    if (!extra?.description && description) sources.push({ text: description, website: true });
    if (s.title) sources.push({ text: s.title });
    const contacts = extractContacts(sources);
    const sponsors = matchSponsors([...sources.map((source) => source.text ?? ""), ...(s.tags ?? [])]);
    return {
      id: s.id,
      login: s.login,
      name: s.name,
      viewers: s.viewers,
      language: s.language,
      title: s.title,
      startedAt: s.startedAt,
      live: s.live,
      telegram: telegramFromContacts(contacts) ?? telegramFromDescription(description) ?? extra?.telegram ?? null,
      followers: extra?.followers ?? null,
      contacts,
      sponsors,
      tags: s.tags,
    };
  });
}

type HelixChannel = {
  id: string;
  broadcaster_login: string;
  display_name: string;
  broadcaster_language: string;
  game_id: string;
  is_live: boolean;
  title: string;
  tags?: string[];
};

// Twitch cannot list offline channels by category. Channel search can include them (live_only=false),
// but needs a text query, so search the category's name and keep the channels whose last category matches.
async function offlineStreams(gameId: string, query: string, after: string | null): Promise<Response> {
  const params: Record<string, string> = { query, first: "100", live_only: "false" };
  if (after) params.after = after;
  const page = await helix<HelixChannel>("search/channels", params);
  const offline = page.data.filter((c) => c.game_id === gameId && !c.is_live);
  const streams = await enrich(
    offline.map((c) => ({
      id: c.id,
      login: c.broadcaster_login,
      name: c.display_name,
      viewers: 0,
      language: c.broadcaster_language || null,
      title: c.title,
      startedAt: null,
      tags: c.tags,
      live: false,
    })),
  );
  return Response.json({ streams, cursor: page.pagination?.cursor ?? null });
}

export async function streams(url: URL): Promise<Response> {
  const key = url.pathname + url.search;
  const hit = streamsCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return new Response(hit.body, { headers: { "Content-Type": "application/json" } });
  }
  const response = await buildStreams(url);
  const body = await response.text();
  if (response.ok) {
    if (streamsCache.size >= STREAMS_LIMIT) {
      const oldest = streamsCache.keys().next().value;
      if (oldest) streamsCache.delete(oldest);
    }
    streamsCache.set(key, { expiresAt: Date.now() + STREAMS_TTL, body });
  }
  return new Response(body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}

// Live pages are reused briefly: a refresh should not re-walk every cursor or re-enrich every channel.
const STREAMS_TTL = 30_000;
const STREAMS_LIMIT = 300;
const streamsCache = new Map<string, { expiresAt: number; body: string }>();

async function buildStreams(url: URL): Promise<Response> {
  const gameId = url.searchParams.get("game_id") ?? "";
  const after = url.searchParams.get("after");
  if (!/^\d+$/.test(gameId)) throw new HttpError(400, "game_id must be a numeric Twitch category id.");
  if (after !== null && !/^[\w+/=-]{1,1000}$/.test(after)) throw new HttpError(400, "after is not a Twitch cursor.");
  if (url.searchParams.get("offline") === "1") {
    const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (!query) throw new HttpError(400, "q must be the category name when offline=1.");
    return offlineStreams(gameId, query, after);
  }
  const params: Record<string, string> = { game_id: gameId, first: "100" };
  if (after) params.after = after;
  const page = await helix<HelixStream>("streams", params);
  const streams = await enrich(
    page.data.map((s) => ({
      id: s.user_id,
      login: s.user_login,
      name: s.user_name,
      viewers: s.viewer_count,
      language: s.language,
      title: s.title,
      startedAt: s.started_at,
      tags: s.tags,
      live: true,
    })),
  );
  return Response.json({ streams, cursor: page.pagination?.cursor ?? null });
}

export type ChannelProfile = {
  login: string;
  id: string;
  name: string;
  description: string | null;
  createdAt: string | null;
  profileImageUrl: string | null;
  followers: number | null;
  contacts: Contact[];
  sponsors: Sponsor[];
  socials: Social[];
  panels: Panel[];
  tags: string[];
  live: { title: string; viewers: number; startedAt: string } | null;
};

// A single channel lookup for the CRM: works whether the channel is live or not.
export async function channelProfile(login: string): Promise<ChannelProfile> {
  const normalized = login.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,30}$/.test(normalized)) throw new HttpError(400, "login must be a Twitch channel name.");
  const [extras, page, livePage] = await Promise.all([
    channelExtras([normalized]).catch((error) => {
      console.error("Could not enrich the channel:", error);
      return new Map<string, Enrichment>();
    }),
    helix<ProfileUser>("users", { login: normalized }),
    helix<HelixStream>("streams", { user_login: normalized }).catch((): Page<HelixStream> => ({ data: [] })),
  ]);
  const user = page.data[0];
  if (!user) throw new HttpError(404, `No Twitch channel named ${normalized}.`);
  const extra = extras.get(normalized);
  const live = livePage.data[0];
  const sources = [...(extra?.sources ?? [])];
  if (live?.title) sources.push({ text: live.title });
  const contacts = extractContacts(sources);
  const sponsors = matchSponsors([...sources.map((source) => source.text ?? ""), ...(live?.tags ?? [])]);
  return {
    login: user.login,
    id: user.id,
    name: user.display_name,
    description: user.description ?? extra?.description ?? null,
    createdAt: user.created_at ?? null,
    profileImageUrl: user.profile_image_url ?? null,
    followers: extra?.followers ?? null,
    contacts,
    sponsors,
    socials: extra?.socials ?? [],
    panels: extra?.panels ?? [],
    tags: live?.tags ?? [],
    live: live ? { title: live.title, viewers: live.viewer_count, startedAt: live.started_at } : null,
  };
}

export async function channel(url: URL): Promise<Response> {
  return Response.json(await channelProfile(url.searchParams.get("login") ?? ""));
}
