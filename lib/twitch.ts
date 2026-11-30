import { setTimeout as sleep } from "node:timers/promises";
import { request as httpsRequest } from "node:https";
import { inspectRedirects } from "./redirects";
import { HttpError } from "./route";
import { extractContacts, type ContactSource } from "./contacts";
import { matchSponsors, mergeSponsors } from "./sponsors";
import { discoverSponsors } from "./sponsor-discovery";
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
  errors?: { message?: string }[];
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
    cache: "no-store",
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
    const url = `https://api.twitch.tv/helix/${path}?${query}`;
    // Node's fetch/undici gets an empty `videos` page from Twitch; the https client does not.
    const res = await httpsGet(url, {
      "Client-Id": requireEnv("TWITCH_CLIENT_ID"),
      Authorization: `Bearer ${token.value}`,
    });
    // A token can be revoked before it expires: renew it once, then give up.
    if (res.status === 401 && attempt === 0) {
      await refreshToken();
      continue;
    }
    if (res.status === 429) {
      const reset = Number(res.headers["ratelimit-reset"]);
      const seconds = reset ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : 60;
      throw new HttpError(429, `Twitch rate limit reached. Try again in ${seconds} seconds.`);
    }
    if (res.status < 200 || res.status >= 300) throw new HttpError(502, `Twitch answered HTTP ${res.status}.`);
    return JSON.parse(res.body) as Page<T>;
  }
}

function httpsGet(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
  }>();
  const request = httpsRequest(url, { method: "GET", headers }, (response) => {
    let body = "";
    response.setEncoding("utf8");
    response.on("data", (chunk: string) => {
      body += chunk;
    });
    response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
  });
  request.setTimeout(15_000, () => request.destroy(new Error("Twitch request timed out.")));
  request.on("error", reject);
  request.end();
  return promise;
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
  complete: boolean;
};

const BATCH_SIZE = 25;
// Prefer a normal channel link over a ?direct message link for the Telegram column.
function telegramFromContacts(contacts: readonly Contact[]): string | null {
  const links = contacts.filter((contact) => contact.kind === "telegram");
  return (links.find((contact) => !contact.direct) ?? links[0])?.value ?? null;
}

async function fetchChannelBatch(logins: string[]): Promise<ChannelResponse[]> {
  const res = await fetch(GQL_URL, {
    method: "POST",
    cache: "no-store",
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

// A failed request is retried (smaller halves for a batch, a pause for a single login), and so are entries Twitch
// answered with errors, so one bad request never leaves a whole batch without followers and contacts.
async function fetchChannelBatchResilient(logins: string[], tries = 3): Promise<ChannelResponse[]> {
  let entries: ChannelResponse[];
  try {
    entries = await fetchChannelBatch(logins);
  } catch (error) {
    if (tries <= 0) throw error;
    if (logins.length > 1) {
      const mid = Math.ceil(logins.length / 2);
      const halves = await Promise.all([logins.slice(0, mid), logins.slice(mid)].map((half) => fetchChannelBatchResilient(half, tries - 1)));
      return halves.flat();
    }
    await sleep(400 * (4 - tries));
    return fetchChannelBatchResilient(logins, tries - 1);
  }
  if (tries <= 0) return entries;
  const failed = logins.filter((_, i) => !entries[i]?.data?.user && entries[i]?.errors?.length);
  if (!failed.length) return entries;
  await sleep(400);
  const retried = await fetchChannelBatchResilient(failed, tries - 1).catch(() => []);
  return [...entries, ...retried];
}

// `onReady` hears about each channel the moment its own data is complete (its batch answered and its links followed),
// so a caller can show it without waiting for the rest.
async function channelExtras(logins: string[], onReady?: (login: string, value: Enrichment) => void): Promise<Map<string, Enrichment>> {
  const found = new Map<string, Enrichment>();
  const missing = [...new Set(logins.map((login) => login.toLowerCase()))];

  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += BATCH_SIZE) batches.push(missing.slice(i, i + BATCH_SIZE));
  // Batches and channels run on their own: a slow sponsor link holds up its channel only.
  const results = await Promise.allSettled(
    batches.map(async (batch) => {
      const entries = await fetchChannelBatchResilient(batch);
      await Promise.all(
        entries.map(async (entry) => {
          const user = entry.data?.user;
          if (!user?.login) return;
          const sources: ContactSource[] = [];
          const links: string[] = [];
          if (user.description) {
            sources.push({ text: user.description, website: true });
            links.push(...(user.description.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []));
          }
          const socials = user.channel?.socialMedias ?? [];
          for (const social of socials) {
            if (social.url) {
              sources.push({ text: social.url, label: social.title ?? social.name ?? null });
              links.push(social.url);
            }
          }
          const panels = user.panels ?? [];
          for (const panel of panels) {
            const text = [panel.title, panel.description, panel.linkURL, panel.imageURL]
              .filter((part): part is string => Boolean(part))
              .join("\n");
            if (text) sources.push({ text });
            if (panel.linkURL) links.push(panel.linkURL);
          }

          // Panel links are often short or affiliate URLs; where they lead is what names the sponsor.
          const redirects = await inspectRedirects(links).catch((error) => {
            console.error("Could not follow channel links:", error);
            return { resolved: new Map<string, string[]>(), complete: false };
          });
          for (const link of links) {
            const hops = redirects.resolved.get(link);
            if (hops) sources.push({ text: hops.join("\n") });
          }
          const contacts = extractContacts(sources);
          const login = user.login.toLowerCase();
          const enrichment: Enrichment = { telegram: telegramFromContacts(contacts), followers: user.followers?.totalCount ?? null, description: user.description ?? null, socials, panels, sources, complete: redirects.complete && !entry.errors?.length && Array.isArray(user.panels) && Array.isArray(user.channel?.socialMedias) };
          found.set(login, enrichment);
          onReady?.(login, enrichment);
        }),
      );
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") console.error("Could not enrich a channel batch:", result.reason);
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

// The channel as listed, before followers and contacts: lets a page reach the screen while enrichment is still running.
const basic = (items: Listed[]): Stream[] =>
  items.map((s) => ({
    id: s.id,
    login: s.login,
    name: s.name,
    viewers: s.viewers,
    language: s.language,
    title: s.title,
    startedAt: s.startedAt,
    live: s.live,
    telegram: null,
    followers: null,
    contacts: [],
    sponsors: [],
    tags: s.tags,
  }));

// One channel as listed plus what is known about it: followers, contacts and sponsors, live or not.
function composeStream(s: Listed, extra: Enrichment | undefined, fallbackDescription: string | undefined): Stream {
  const description = extra?.description ?? fallbackDescription;
  const sources = [...(extra?.sources ?? [])];
  if (!extra?.description && description) sources.push({ text: description, website: true });
  if (s.title) sources.push({ text: s.title });
  const contacts = extractContacts(sources);
  const sponsors = mergeSponsors(
    matchSponsors([...sources.map((source) => source.text ?? ""), ...(s.tags ?? [])]),
    discoverSponsors(sources, { login: s.login, name: s.name }),
  );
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
}

// `onStream` hears about each channel as soon as its own followers, contacts and sponsors are known.
async function enrich(items: Listed[], onStream?: (stream: Stream) => void): Promise<Stream[]> {
  const byLogin = new Map<string, Listed[]>();
  for (const item of items) {
    const login = item.login.toLowerCase();
    byLogin.set(login, [...(byLogin.get(login) ?? []), item]);
  }
  const done = new Map<string, Stream>();
  const emit = (stream: Stream) => {
    done.set(stream.id, stream);
    onStream?.(stream);
  };
  try {
    await channelExtras(items.map((s) => s.login), (login, extra) => {
      for (const item of byLogin.get(login) ?? []) if (!done.has(item.id)) emit(composeStream(item, extra, undefined));
    });
  } catch (error) {
    console.error("Could not fetch channel followers and social links:", error);
  }

  // Helix descriptions are only a fallback for when Twitch's GraphQL is unavailable.
  let descriptions = new Map<string, string>();
  if (!done.size) {
    try {
      descriptions = await descriptionsFor(items.map((s) => s.id));
    } catch (error) {
      console.error("Could not fetch channel descriptions:", error);
    }
  }
  // Channels Twitch had nothing for still get a row of their own.
  for (const item of items) if (!done.has(item.id)) emit(composeStream(item, undefined, descriptions.get(item.id)));
  return items.map((s) => done.get(s.id)!);
}

type HelixVideo = {
  user_id: string;
  user_login: string;
  user_name: string;
  language: string;
  title: string;
  created_at: string;
};

// Twitch cannot list offline channels, but it can list a category's recent broadcasts (optionally one language). One listing stops after 600 broadcasts, so the caller reads it sorted by time and by views.
// Whoever broadcast in the last day and is not live now is offline and recent; the client drops the ones that are live.
async function recentStreams(gameId: string, language: string, sort: string, period: string, days: number, fast: boolean, after: string | null): Promise<Response> {
  // Twitch only knows "day" and "week"; the exact window is applied to each broadcast's start below.
  const params: Record<string, string> = { game_id: gameId, type: "archive", period, sort, first: "100" };
  if (language) params.language = language;
  if (after) params.after = after;
  const page = await helix<HelixVideo>("videos", params);
  // A channel can have several broadcasts: the newest is listed first.
  const newest = new Map<string, HelixVideo>();
  const since = Date.now() - days * 86_400_000;
  for (const video of page.data) if (!newest.has(video.user_id) && Date.parse(video.created_at) >= since) newest.set(video.user_id, video);
  const listed: Listed[] = [...newest.values()].map((v) => ({
      id: v.user_id,
      login: v.user_login,
      name: v.user_name,
      viewers: 0,
      language: v.language || null,
      title: v.title,
      startedAt: v.created_at,
      live: false,
  }));
  return Response.json({ streams: fast ? basic(listed) : await enrich(listed), cursor: page.pagination?.cursor ?? null });
}

export async function streams(url: URL): Promise<Response> {
  const response = await buildStreams(url);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function buildStreams(url: URL): Promise<Response> {
  const gameId = url.searchParams.get("game_id") ?? "";
  const after = url.searchParams.get("after");
  if (!/^\d+$/.test(gameId)) throw new HttpError(400, "game_id must be a numeric Twitch category id.");
  const anyCategory = gameId === "0";
  if (after !== null && !/^[\w+/=-]{1,1000}$/.test(after)) throw new HttpError(400, "after is not a Twitch cursor.");
  const fast = url.searchParams.get("fast") === "1";
  if (url.searchParams.get("offline") === "1") {
    if (anyCategory) throw new HttpError(400, "Offline streamers need a specific category.");
    const language = url.searchParams.get("lang") ?? "";
    if (language && !/^[a-z]{2,8}$/.test(language)) throw new HttpError(400, "lang must be a Twitch language code.");
    const sort = url.searchParams.get("sort") ?? "time";
    if (sort !== "time" && sort !== "views") throw new HttpError(400, "sort must be time or views.");
    const days = Number(url.searchParams.get("days") ?? "1");
    if (![1, 3, 5, 7].includes(days)) throw new HttpError(400, "days must be 1, 3, 5 or 7.");
    const period = url.searchParams.get("period") ?? "day";
    if (period !== "day" && period !== "week") throw new HttpError(400, "period must be day or week.");
    return recentStreams(gameId, language, sort, period, days, fast, after);
  }
  const params: Record<string, string | string[]> = { first: "100" };
  if (!anyCategory) params.game_id = gameId;
  if (after) params.after = after;
  // Twitch filters by language itself, so a language choice means fewer pages to walk. "unknown" has no Twitch code: it needs everything.
  const languages = (url.searchParams.get("lang") ?? "").split(",").filter(Boolean);
  if (languages.length > 100 || languages.some((code) => !/^[a-z]{2,3}(-[a-z]{2,4})?$/.test(code) && code !== "unknown")) {
    throw new HttpError(400, "lang must be a comma-separated list of Twitch language codes.");
  }
  if (languages.length && !languages.includes("unknown")) params.language = languages;
  const page = await helix<HelixStream>("streams", params);
  const listed: Listed[] = page.data.map((s) => ({
      id: s.user_id,
      login: s.user_login,
      name: s.user_name,
      viewers: s.viewer_count,
      language: s.language,
      title: s.title,
      startedAt: s.started_at,
      tags: s.tags,
      live: true,
  }));
  return Response.json({ streams: fast ? basic(listed) : await enrich(listed), cursor: page.pagination?.cursor ?? null });
}

export async function collectRosterPage(params: URLSearchParams) {
  const url = new URL(`http://localhost/api/streams?${params}`);
  const response = await buildStreams(url);
  const page = await response.json() as { streams: Listed[]; cursor: string | null };
  return { cursor: page.cursor, streams: page.streams.map((row) => composeStream(row, undefined, undefined)) };
}

export async function collectProfileFacts(rows: Stream[]) {
  const extras = await channelExtras(rows.map((row) => row.login));
  return rows.flatMap((row) => {
    const extra = extras.get(row.login.toLowerCase());
    if (!extra) return [];
    const { followers, contacts, sponsors, telegram } = composeStream({ ...row, live: row.live !== false, title: "", tags: undefined }, extra, undefined);
    return [{ id: row.id, complete: extra.complete, facts: { followers, contacts, sponsors, telegram }, evidence: extra.sources }];
  });
}

// Followers, contacts and sponsors for channels the client already has (the "fast" pages come without them).
export async function enrichRequest(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  if (!Array.isArray(body) || body.length > 100) throw new HttpError(400, "Expected an array of at most 100 channels.");
  const text = (value: unknown, max: number) => (typeof value === "string" && value.length <= max ? value : null);
  const items: Listed[] = body.map((raw: Record<string, unknown>) => {
    const id = text(raw?.id, 64);
    const login = text(raw?.login, 64);
    const name = text(raw?.name, 128);
    const title = text(raw?.title, 500);
    if (!id || !login || !name || title === null || typeof raw.viewers !== "number" || typeof raw.live !== "boolean") {
      throw new HttpError(400, "Each channel needs id, login, name, title, viewers and live.");
    }
    return {
      id,
      login,
      name,
      title,
      viewers: raw.viewers,
      live: raw.live,
      language: text(raw.language, 16),
      startedAt: text(raw.startedAt, 40),
      tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 20) : undefined,
    };
  });
  // One JSON stream per channel, sent the moment that channel is ready.
  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        await enrich(items, (done) => {
          if (!cancelled) controller.enqueue(encoder.encode(`${JSON.stringify(done)}\n`));
        });
        if (!cancelled) controller.close();
      } catch (error) {
        console.error(error);
        if (!cancelled) controller.error(error);
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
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
  const sponsors = mergeSponsors(
    matchSponsors([...sources.map((source) => source.text ?? ""), ...(live?.tags ?? [])]),
    discoverSponsors(sources, { login: user.login, name: user.display_name }),
  );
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
