// Shapes the /api routes return and the dashboard consumes.

export type Category = { id: string; name: string };

export type ContactKind =
  | "email"
  | "telegram"
  | "discord"
  | "vk"
  | "youtube"
  | "boosty"
  | "donationalerts"
  | "memealerts"
  | "instagram"
  | "tiktok"
  | "kick"
  | "vkplay"
  | "steam"
  | "website";

export type Contact = {
  kind: ContactKind;
  // An email address, or a canonical https URL.
  value: string;
  // The Twitch social-link title, when the contact came from one.
  label: string | null;
  // Telegram ?direct links open the channel's direct messages.
  direct?: boolean;
};

export type SponsorCategory = "casino" | "roulette" | "upgrader" | "cases" | "betting" | "skins" | "crowdfunding" | "other";

export type Sponsor = { id: string; name: string; categories: SponsorCategory[]; discovered?: boolean };

export type Stream = {
  id: string;
  login: string;
  name: string;
  viewers: number;
  language: string | null;
  title: string;
  startedAt: string | null;
  // False for a channel that is offline right now; absent means live.
  live?: boolean;
  // The Selenium sidecar does not look up Telegram links, so it omits this.
  telegram?: string | null;
  // Helix only; null when Twitch did not report it.
  followers?: number | null;
  // Enriched from the channel description, social links and panels.
  contacts?: Contact[];
  sponsors?: Sponsor[];
  // Only indexed rows set these; an incomplete lookup is not proof of no contacts or sponsors.
  profileChecked?: boolean;
  profilePending?: boolean;
  profileStale?: boolean;
  tags?: string[];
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
