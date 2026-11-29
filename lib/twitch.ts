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

// Prefer a normal channel link over a ?direct message link for the Telegram column.
function telegramFromContacts(contacts: readonly Contact[]): string | null {
  const links = contacts.filter((contact) => contact.kind === "telegram");
  return (links.find((contact) => !contact.direct) ?? links[0])?.value ?? null;
}

async function channelExtras(logins: string[]): Promise<Map<string, Enrichment>> {
  const found = new Map<string, Enrichment>();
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
      body: JSON.stringify(batch.map((login) => ({ query: CHANNEL_QUERY, variables: { login } }))),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Twitch GraphQL answered HTTP ${res.status}`);
    const body = (await res.json()) as ChannelResponse[] | { errors?: { message?: string }[] };
    if (!Array.isArray(body)) throw new Error("Twitch GraphQL rejected the channel batch.");
    for (const entry of body) {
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
      found.set(user.login.toLowerCase(), {
        telegram: telegramFromContacts(contacts),
        followers: user.followers?.totalCount ?? null,
        description: user.description ?? null,
        socials,
        panels,
        sources,
      });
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

  let extras = new Map<string, Enrichment>();
  try {
    extras = await channelExtras(page.data.map((s) => s.user_login));
  } catch (error) {
    console.error("Could not fetch channel followers and social links:", error);
  }

  return Response.json({
    streams: page.data.map((s): Stream => {
      const extra = extras.get(s.user_login.toLowerCase());
      const description = descriptions.get(s.user_id);
      const sources = [...(extra?.sources ?? [])];
      if (description && description !== extra?.description) sources.push({ text: description, website: true });
      if (s.title) sources.push({ text: s.title });
      const contacts = extractContacts(sources);
      const sponsors = matchSponsors([...sources.map((source) => source.text ?? ""), ...(s.tags ?? [])]);
      return {
        id: s.user_id,
        login: s.user_login,
        name: s.user_name,
        viewers: s.viewer_count,
        language: s.language,
        title: s.title,
        startedAt: s.started_at,
        telegram: telegramFromContacts(contacts) ?? telegramFromDescription(description) ?? extra?.telegram ?? null,
        followers: extra?.followers ?? null,
        contacts,
        sponsors,
        tags: s.tags,
      };
    }),
    cursor: page.pagination?.cursor ?? null,
  });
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
