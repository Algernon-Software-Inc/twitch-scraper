import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Sponsor panels usually link through a short or affiliate URL (fnbt.link/..., clicks.example/...) whose own text names no brand.
// Following the redirects server-side exposes the real destination so the sponsor matcher can see it.

const MAX_HOPS = 6;
const TIMEOUT_MS = 4000;
const linkParallel = Number(process.env.CHANNEL_LINK_PARALLEL ?? 8);
const PARALLEL = Number.isInteger(linkParallel) && linkParallel >= 1 && linkParallel <= 100 ? linkParallel : 8;

// Platforms that never redirect to a sponsor; skipping them saves most of the requests.
const SKIP_HOSTS = [
  "twitch.tv", "t.me", "telegram.me", "telegram.org", "telegram.dog", "youtube.com", "youtu.be", "vk.com", "vk.ru", "vkvideo.ru", "vkplay.live",
  "discord.gg", "discord.com", "instagram.com", "tiktok.com", "kick.com", "x.com", "twitter.com", "facebook.com", "steamcommunity.com",
  "boosty.to", "donationalerts.com", "donatepay.ru", "donatex.gg", "memealerts.com", "streamlabs.com", "patreon.com", "ko-fi.com", "paypal.com",
  "wikipedia.org", "google.com", "github.com",
];


const skipped = (host: string) => SKIP_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));

function privateAddress(address: string): boolean {
  if (address.includes(":")) {
    const a = address.toLowerCase();
    return a === "::1" || a === "::" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80") || a.startsWith("::ffff:");
  }
  const [a = 0, b = 0] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}

// Channel owners control these links, so never let one point the server at its own network.
async function safeHost(host: string): Promise<boolean> {
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return !privateAddress(host);
  try {
    const addresses = await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => !privateAddress(address));
  } catch {
    return false;
  }
}

const PAGE_BYTES = 64 * 1024;
const META = /<title[^>]*>([^<]*)|<meta[^>]+(?:name|property)=["'](?:description|og:title|og:description|og:site_name)["'][^>]*>/gi;

// Landing pages of sponsor links name the brand in their title and description even when the URL does not.
// Interstitials (metacorp.gg) forward with <meta http-equiv="refresh">, which is a redirect too.
const REFRESH = /<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=\s*([^"'>\s]+)/i;

async function pageText(res: Response): Promise<{ text: string; refresh: string | null }> {
  const reader = res.body?.getReader();
  if (!reader) return { text: "", refresh: null };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < PAGE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const html = new TextDecoder().decode(Buffer.concat(chunks));
  const head = html.slice(0, html.search(/<\/head>/i) + 1 || undefined);
  const parts: string[] = [];
  for (const match of head.matchAll(META)) {
    parts.push(match[1] ?? match[0].match(/content=["']([^"']*)["']/i)?.[1] ?? "");
  }
  return { text: parts.filter(Boolean).join("\n"), refresh: html.match(REFRESH)?.[1] ?? null };
}

// Every URL visited after the first one, then the final page's title and description; null entries never occur.
async function follow(start: string): Promise<{ hops: string[]; complete: boolean }> {
  const found: string[] = [];
  let current = start;
  for (let i = 0; i < MAX_HOPS; i++) {
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      break;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") break;
    if (i > 0 && skipped(url.hostname)) return { hops: found, complete: true };
    if (!(await safeHost(url.hostname))) return { hops: found, complete: false };
    let location: string | null = null;
    try {
      const res = await fetch(url, {
        redirect: "manual",
        cache: "no-store",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; twitch-scraper/1.0)", Accept: "text/html" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        void res.body?.cancel();
        location = res.headers.get("location");
      } else if (res.ok && (res.headers.get("content-type") ?? "").includes("html")) {
        const page = await pageText(res);
        if (page.refresh) location = page.refresh;
        else if (page.text) found.push(page.text);
      } else {
        void res.body?.cancel();
        if (!res.ok && res.status !== 404 && res.status !== 410) return { hops: found, complete: false };
      }
    } catch {
      return { hops: found, complete: false };
    }
    if (!location) return { hops: found, complete: true };
    current = new URL(location, url).href;
    found.push(current);
  }
  return { hops: found, complete: false };
}

// Every request to a channel's link goes through one gate: channels resolve their links side by side, so the limit has to be global.
let active = 0;
const waiting: (() => void)[] = [];
async function gated<T>(task: () => Promise<T>): Promise<T> {
  if (active >= PARALLEL) {
    const { promise, resolve } = Promise.withResolvers<void>();
    waiting.push(resolve);
    await promise;
  }
  else active++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}



export async function inspectRedirects(urls: Iterable<string>) {
  const queue = [...new Set(urls)].filter((url) => {
    try {
      return !skipped(new URL(url).hostname);
    } catch {
      return false;
    }
  });
  const resolved = new Map<string, string[]>();
  let complete = true;
  const worker = async () => {
    for (let url = queue.pop(); url; url = queue.pop()) {
      const { hops, complete: checked } = await gated(() => follow(url));
      complete &&= checked;
      if (hops.length) resolved.set(url, hops);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  return { resolved, complete };
}
