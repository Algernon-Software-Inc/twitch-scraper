const TELEGRAM_LINK =
  /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/((?:s\/)?[A-Za-z0-9_+/]+)/i;
const TELEGRAM_RESOLVE = /tg:\/\/resolve\?[^\s]*\bdomain=([A-Za-z0-9_]+)/i;

// Returns a canonical https://t.me/... link from a channel description.
// Descriptions are plain text, so one match is enough for the table column.
export function telegramFromDescription(description: string | null | undefined): string | null {
  if (!description) return null;

  const direct = description.match(TELEGRAM_LINK);
  if (direct) {
    const path = direct[1].replace(/[/.,;:!?]+$/, "");
    return path ? `https://t.me/${path}` : null;
  }

  const resolve = description.match(TELEGRAM_RESOLVE);
  return resolve ? `https://t.me/${resolve[1]}` : null;
}
