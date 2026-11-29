// Shapes the /api routes return and the dashboard consumes.

export type Category = { id: string; name: string };

export type Stream = {
  id: string;
  login: string;
  name: string;
  viewers: number;
  language: string | null;
  title: string;
  startedAt: string | null;
  // The Selenium sidecar does not look up Telegram links, so it omits this.
  telegram?: string | null;
};

// "helix" is the official API; the others are the Python sidecar's scrapers,
// which can only return a first page per language.
export type Source = "helix" | "selenium" | "graphql";

export type StreamsPage = {
  streams: Stream[];
  cursor?: string | null;
  source?: Source;
  complete?: boolean;
  perLanguageLimit?: number;
};
