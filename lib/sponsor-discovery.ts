import { matchSponsors } from "./sponsors";
import type { Sponsor, SponsorCategory } from "./types";

type Source = { text?: string | null; website?: boolean };

// Platforms, payment/merch pages and shorteners are not sponsors. Short links are
// deliberately skipped until redirect resolution exists.
const EXCLUDED_HOSTS = [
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
  "facebook.com",
  "fb.com",
  "fb.me",
  "twitter.com",
  "x.com",
  "threads.net",
  "linkedin.com",
  "reddit.com",
  "pinterest.com",
  "snapchat.com",
  "whatsapp.com",
  "epicgames.com",
  "gog.com",
  "steampowered.com",
  "amazon.com",
  "ebay.com",
  "adjust.com",
  "adj.st",
  "appmetrica.yandex.com",
  "appmetrica.yandex.ru",
  "sba.yandex.ru",
  "betterplace.org",
  "trade.re",
  "traderepublic.com",
  "youtube.com",
  "youtu.be",
  "vk.com",
  "vk.ru",
  "vkvideo.ru",
  "vkplay.live",
  "boosty.to",
  "donationalerts.com",
  "donationalerts.ru",
  "donatex.gg",
  "memealerts.com",
  "kinopoisk.ru",
  "go.link",
  "instagram.com",
  "tiktok.com",
  "kick.com",
  "steamcommunity.com",
  "gosuslugi.ru",
  "rkn.gov.ru",
  "patreon.com",
  "onlyfans.com",
  "paypal.com",
  "yoomoney.ru",
  "qiwi.com",
  "tinkoff.ru",
  "sberbank.ru",
  "sberbank.com",
  "sber.ru",
  "cloudtips.ru",
  "donatello.ru",
  "donatepay.ru",
  "streamlabs.com",
  "streamelements.com",
  "linktr.ee",
  "taplink.cc",
  "beacons.ai",
  "solo.to",
  "carrd.co",
  "allmylinks.com",
  "linkin.bio",
  "vk.cc",
  "clck.ru",
  "bit.ly",
  "goo.gl",
  "tinyurl.com",
  "t.co",
  "is.gd",
  "cutt.ly",
  "shorturl.at",
  "short.gy",
  "rebrand.ly",
  "ozon.ru",
  "wildberries.ru",
  "market.yandex.ru",
  "aliexpress.ru",
  "playerok.com",
  "avito.ru",
  "docs.google.com",
  "google.com",
  "forms.gle",
];

const AFFILIATE_PARAMS = [
  "erid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "ref",
  "ref_id",
  "aff",
  "aff_id",
  "affiliate",
  "partner",
  "partner_id",
  "promo",
  "promocode",
  "bonus",
  "subid",
  "sub_id",
  "clickid",
  "gclid",
  "yclid",
];

const AFFILIATE_SEGMENTS = ["link", "go", "aff", "affiliate", "partner", "promo", "bonus", "ref", "redirect", "out", "click", "r", "away"];

// Keywords that identify a category inside the domain itself. Word boundaries
// matter: `betterplace.org` must not become a betting sponsor.
const DOMAIN_SIGNALS: readonly [SponsorCategory, RegExp][] = [
  ["casino", /casino|kazino|jackpot|slot|vegas|lucky|fortune/],
  ["roulette", /roulette|ruletka/],
  ["upgrader", /upgrade|upgrader/],
  ["cases", /(?:^|[^a-z])cases?(?:[^a-z]|$)|crate/],
  ["betting", /(?:^|[^a-z])(?:bet|bets|betting|bookmaker|sportsbook|odds|stavka)(?:[^a-z]|$)/],
  ["skins", /(?:^|[^a-z])skins?(?:[^a-z]|$)/],
];

// Keywords that identify a category inside panel/description copy. English words
// use boundaries so "CaseOh" or "betterplace" do not match.
const TEXT_SIGNALS: readonly [SponsorCategory, RegExp][] = [
  ["casino", /(казино|\bcasino\b|\bslots?\b|\bjackpot\b)/i],
  ["roulette", /(рулетк|\broulette\b)/i],
  ["upgrader", /(апгрейд|upgrader)/i],
  ["cases", /(кейс|case opening|open case|case battle|\bcases\b)/i],
  ["betting", /(ставк|букмекер|\bbetting\b|\bbookmaker\b|\bodds\b)/i],
  ["skins", /(скин|\bskins?\b)/i],
];

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const BARE_DOMAIN_RE =
  /(?:^|[\s(])((?:[a-z0-9-]+\.)+(?:ru|com|net|org|io|gg|bet|casino|live|tv|me|cc|co|app|site|store|shop|xyz|top|club|win))(?![a-z0-9-])(?:\/[^\s)]*)?/gi;

function toUrl(raw: string): URL | null {
  const value = raw.trim().replace(/[).,;:!?'"\]]+$/g, "");
  if (!value) return null;
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
}

function isExcluded(host: string): boolean {
  return EXCLUDED_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));
}

function siteOf(host: string): string {
  const parts = host.split(".");
  const second = parts.at(-2) ?? "";
  const take = ["co", "com", "net", "org", "ac", "gov"].includes(second) ? 3 : 2;
  return parts.slice(-take).join(".");
}

function brandName(host: string): string {
  const core = siteOf(host).split(".")[0] ?? "";
  return core.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

type Identity = { login?: string; name?: string };

// A streamer's own domain (caseoh.com, nixjke.ru) is a personal site/merch, not a sponsor.
function isPersonal(host: string, identity?: Identity): boolean {
  const label = (siteOf(host).split(".")[0] ?? "").replace(/[^a-z0-9]/g, "");
  if (label.length < 4) return false;
  return [identity?.login, identity?.name].some((value) => {
    const normalized = (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return normalized.length >= 4 && (normalized.includes(label) || label.includes(normalized));
  });
}

function categoriesOf(signals: readonly [SponsorCategory, RegExp][], text: string): SponsorCategory[] {
  return signals.filter(([, pattern]) => pattern.test(text)).map(([category]) => category);
}

// Finds sponsor domains that are not in the static brand list: affiliate links
// (`erid`, utm/ref/aff/partner/promo, /go//link/ paths) and domains whose name or
// panel copy identifies the gambling vertical. Unrelated personal/merch sites are
// skipped; short links need redirect resolution and are skipped too.
export function discoverSponsors(sources: readonly Source[], identity?: Identity): Sponsor[] {
  const found = new Map<string, Sponsor>();
  for (const source of sources) {
    if (!source.text) continue;
    const urls = new Set<string>();
    for (const match of source.text.matchAll(URL_RE)) urls.add(match[0]);
    for (const match of source.text.matchAll(BARE_DOMAIN_RE)) urls.add(match[1]);
    const textCategories = categoriesOf(TEXT_SIGNALS, source.text);
    const hint = /(спонсор|промокод|promo|партнер|partner|реклама|advertis|bonus)/i.test(source.text);

    for (const raw of urls) {
      let url = toUrl(raw);
      if (!url) continue;
      // Adjust can advertise an explicit destination even when its landing page doesn't redirect.
      const wrapper = url;
      if (/(?:^|\.)adj\.st$/.test(wrapper.hostname)) {
        const target = wrapper.searchParams.get("adj_redirect");
        if (!target || !/^https?:\/\//i.test(target)) continue;
        url = toUrl(target);
        if (!url) continue;
      }
      const host = url.hostname.replace(/^www\./i, "").toLowerCase();
      if (!host || isExcluded(host) || isPersonal(host, identity)) continue;
      // Curated brands already handle their own domains and names.
      if (matchSponsors([url.href]).length) continue;

      const params = new Set([...url.searchParams.keys()].map((key) => key.toLowerCase()));
      const strong = /[?&]erid=[^&#\s]+/i.test(url.search) || /[?&]erid=[^&#\s]+/i.test(wrapper.search);
      const weak =
        AFFILIATE_PARAMS.some((param) => params.has(param)) ||
        url.pathname
          .toLowerCase()
          .split("/")
          .some((segment) => AFFILIATE_SEGMENTS.includes(segment));
      const domainCategories = categoriesOf(DOMAIN_SIGNALS, host);
      // A panel word alone is not enough: only an ad marker, a category in the
      // domain, or an affiliate link plus matching copy is trusted.
      const accepted = strong || domainCategories.length > 0 || (weak && (textCategories.length > 0 || hint));
      if (!accepted) continue;

      const categories = [...new Set([...domainCategories, ...textCategories])];
      const id = siteOf(host);
      const name = brandName(host);
      if (!id || !name) continue;
      const existing = found.get(id);
      if (existing) {
        for (const category of categories) if (!existing.categories.includes(category)) existing.categories.push(category);
        continue;
      }
      found.set(id, { id, name, categories: categories.length ? categories : ["other"], discovered: true });
    }
  }
  return [...found.values()];
}
