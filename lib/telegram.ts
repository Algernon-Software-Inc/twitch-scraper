export type TelegramLink = { url: string; direct: boolean };

const TELEGRAM_LINK =
  /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/((?:s\/)?[A-Za-z0-9_+/%-]+)(\?[^\s,;)\]}>"']*)?/gi;
const TELEGRAM_RESOLVE = /tg:\/\/resolve\?([^\s,;)\]}>"']+)/gi;
const TELEGRAM_HANDLE = /(?:^|\s)(?:тг|telegram|телега|телеграм|tg)\s*[:—–-]?\s*@([A-Za-z][A-Za-z0-9_]{4,31})/gi;

function canonical(path: string, direct: boolean): string | null {
  // `path` can be a channel name, a public invite (`+hash`) or a preview link (`s/name`).
  const cleaned = path.replace(/[.,;:!?]+$/g, "").replace(/\/+$/g, "");
  if (!cleaned || cleaned === "s") return null;
  return `https://t.me/${cleaned}${direct ? "?direct" : ""}`;
}

// Every Telegram channel/account link in a description: channels, invites and
// `?direct` message links are all kept, in the order they appear.
export function telegramsFromText(text: string | null | undefined): TelegramLink[] {
  if (!text) return [];
  const seen = new Set<string>();
  const links: TelegramLink[] = [];
  const add = (path: string, direct: boolean) => {
    const url = canonical(path, direct);
    if (!url || seen.has(url)) return;
    seen.add(url);
    links.push({ url, direct });
  };

  for (const match of text.matchAll(TELEGRAM_LINK)) {
    const query = match[2] ?? "";
    add(match[1], /(?:^|[?&])direct(?:[=&]|$)/i.test(query) || /\bdirect\b/i.test(query));
  }
  for (const match of text.matchAll(TELEGRAM_RESOLVE)) {
    const params = new URLSearchParams(match[1]);
    const domain = params.get("domain");
    if (domain) add(domain, params.has("direct"));
  }
  for (const match of text.matchAll(TELEGRAM_HANDLE)) add(match[1], false);
  return links;
}

// Returns a canonical https://t.me/... link from a channel description.
// Descriptions are plain text, so one match is enough for the table column.
export function telegramFromDescription(description: string | null | undefined): string | null {
  return telegramsFromText(description)[0]?.url ?? null;
}
