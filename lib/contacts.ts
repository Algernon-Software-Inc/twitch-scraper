import type { Contact, ContactKind } from "./types";
import { telegramsFromText } from "./telegram";

// A field group that may contain contact details. Descriptions may also expose a
// plain website; panel links are usually shops, donations or sponsors, so they do not.
export type ContactSource = {
  text?: string | null;
  label?: string | null;
  website?: boolean;
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const DISCORD = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]+/gi;
const VK = /(?:https?:\/\/)?(?:www\.|m\.)?vk\.(?:com|ru)\/[A-Za-z0-9._@-]+/gi;
const VK_VIDEO = /(?:https?:\/\/)?(?:www\.|m\.)?(?:live\.)?vkvideo\.ru\/[A-Za-z0-9._@/-]+/gi;
const YOUTUBE =
  /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:@[\w.-]+|channel\/[\w-]+|user\/[\w.-]+|c\/[\w.-]+)|youtu\.be\/[\w-]+)/gi;
const BOOSTY = /(?:https?:\/\/)?(?:www\.)?boosty\.to\/[A-Za-z0-9._-]+/gi;
const DONATION_ALERTS = /(?:https?:\/\/)?(?:www\.)?donationalerts\.com\/r\/[A-Za-z0-9._-]+/gi;
const MEME_ALERTS = /(?:https?:\/\/)?(?:www\.)?memealerts\.com\/[A-Za-z0-9._-]+/gi;
const INSTAGRAM = /(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9._]+/gi;
const TIKTOK = /(?:https?:\/\/)?(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+/gi;
const KICK = /(?:https?:\/\/)?(?:www\.)?kick\.com\/[A-Za-z0-9._-]+/gi;
const VK_PLAY = /(?:https?:\/\/)?(?:www\.)?vkplay\.live\/[A-Za-z0-9._-]+/gi;
const STEAM = /(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(?:id|profiles)\/[A-Za-z0-9_-]+/gi;
const WEB_URL = /https?:\/\/[^\s<>"')\]]+/gi;

const ORDER: Record<ContactKind, number> = {
  telegram: 0,
  email: 1,
  discord: 2,
  vk: 3,
  youtube: 4,
  boosty: 5,
  donationalerts: 6,
  memealerts: 7,
  instagram: 8,
  tiktok: 9,
  kick: 10,
  vkplay: 11,
  steam: 12,
  website: 13,
};

// Platforms handled by a dedicated pattern, plus Twitch's own infrastructure.
const KNOWN_HOSTS = [
  "twitch.tv",
  "jtvnw.net",
  "ttvnw.net",
  "telesco.pe",
  "telegram.org",
  "t.me",
  "telegram.me",
  "telegram.dog",
  "discord.gg",
  "discord.com",
  "discordapp.com",
  "youtube.com",
  "youtu.be",
  "vk.com",
  "vk.ru",
  "vkvideo.ru",
  "vkplay.live",
  "boosty.to",
  "donationalerts.com",
  "memealerts.com",
  "instagram.com",
  "tiktok.com",
  "kick.com",
  "steamcommunity.com",
  "gosuslugi.ru",
];

const VK_NON_PROFILE: Record<string, true> = { away: true, share: true, video_ext: true, im: true, feed: true, wall: true, app: true, dev: true };

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function canonical(raw: string): string | null {
  let value = raw.trim().replace(/[).,;:!?'"\]]+$/g, "");
  if (!value) return null;
  if (value.startsWith("//")) value = `https:${value}`;
  else if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function ignoredHost(host: string): boolean {
  return KNOWN_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));
}

// Extracts every contact we can read from channel text, links and panel URLs.
// Duplicates are dropped; Telegram channel and direct-message links both survive.
export function extractContacts(sources: readonly ContactSource[]): Contact[] {
  const seen = new Set<string>();
  const contacts: Contact[] = [];
  const add = (kind: ContactKind, value: string, label?: string | null, direct = false) => {
    if (!value) return;
    const key = `${kind}|${value.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    contacts.push({ kind, value, label: label || null, ...(direct ? { direct: true } : {}) });
  };
  const addMatches = (kind: ContactKind, regex: RegExp, text: string, source: ContactSource) => {
    for (const match of text.matchAll(regex)) {
      const url = canonical(match[0]);
      if (!url) continue;
      if (kind === "vk" && VK_NON_PROFILE[new URL(url).pathname.split("/")[1] ?? ""]) continue;
      add(kind, url, source.label);
    }
  };

  for (const source of sources) {
    if (!source.text) continue;
    const text = decode(source.text);

    for (const email of text.match(EMAIL) ?? []) add("email", email.toLowerCase(), source.label);
    for (const telegram of telegramsFromText(text)) add("telegram", telegram.url, source.label, telegram.direct);

    addMatches("discord", DISCORD, text, source);
    addMatches("vk", VK, text, source);
    addMatches("vk", VK_VIDEO, text, source);
    addMatches("youtube", YOUTUBE, text, source);
    addMatches("boosty", BOOSTY, text, source);
    addMatches("donationalerts", DONATION_ALERTS, text, source);
    addMatches("memealerts", MEME_ALERTS, text, source);
    addMatches("instagram", INSTAGRAM, text, source);
    addMatches("tiktok", TIKTOK, text, source);
    addMatches("kick", KICK, text, source);
    addMatches("vkplay", VK_PLAY, text, source);
    addMatches("steam", STEAM, text, source);

    if (source.website) {
      for (const raw of text.match(WEB_URL) ?? []) {
        const url = canonical(raw);
        if (!url) continue;
        if (ignoredHost(hostOf(url))) continue;
        add("website", url);
      }
    }
  }

  return contacts.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.value.localeCompare(b.value));
}
