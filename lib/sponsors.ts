import type { Sponsor } from "./types";

type Brand = Sponsor & { pattern: RegExp };

// Latin-only betting brands. Patterns use explicit boundaries because the text
// can be a URL (`betboom.ru`, `ru.winline.ru`) or a panel file name.
export const SPONSOR_BRANDS: readonly Brand[] = [
  { id: "winline", name: "Winline", pattern: /(?:^|[^a-z0-9])win[\s_-]?line(?:bet)?(?:[^a-z0-9]|$)/ },
  { id: "betboom", name: "BetBoom", pattern: /(?:^|[^a-z0-9])bet[\s_-]?boom(?:[^a-z0-9]|$)/ },
  { id: "1win", name: "1win", pattern: /(?:^|[^a-z0-9])1win(?:[^a-z0-9]|$)/ },
  { id: "1xbet", name: "1xBet", pattern: /(?:^|[^a-z0-9])1x[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "parimatch", name: "Parimatch", pattern: /(?:^|[^a-z0-9])pari[\s_-]?match(?:[^a-z0-9]|$)/ },
  { id: "fonbet", name: "Fonbet", pattern: /(?:^|[^a-z0-9])fon[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "ligastavok", name: "Ligastavok", pattern: /(?:^|[^a-z0-9])liga[\s_-]?stavok(?:[^a-z0-9]|$)/ },
  { id: "betcity", name: "Betcity", pattern: /(?:^|[^a-z0-9])bet[\s_-]?city(?:[^a-z0-9]|$)/ },
  { id: "melbet", name: "Melbet", pattern: /(?:^|[^a-z0-9])mel[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "mostbet", name: "Mostbet", pattern: /(?:^|[^a-z0-9])most[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "marathonbet", name: "Marathonbet", pattern: /(?:^|[^a-z0-9])marathon[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "zenitbet", name: "Zenitbet", pattern: /(?:^|[^a-z0-9])zenit[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "baltbet", name: "Baltbet", pattern: /(?:^|[^a-z0-9])balt[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "olimpbet", name: "Olimpbet", pattern: /(?:^|[^a-z0-9])olimp[\s_-]?bet(?:[^a-z0-9]|$)/ },
  { id: "ggbet", name: "GG.Bet", pattern: /(?:^|[^a-z0-9])gg[\s._-]?bet(?:[^a-z0-9]|$)/ },
  { id: "leon", name: "Leon", pattern: /(?:^|[^a-z0-9])leon(?:bet|bets)?\.(?:ru|com)(?:[^a-z0-9]|$)|(?:^|[^a-z0-9])leonbets?(?:[^a-z0-9]|$)/ },
  { id: "betway", name: "Betway", pattern: /(?:^|[^a-z0-9])bet[\s_-]?way(?:[^a-z0-9]|$)/ },
  { id: "vulkanbet", name: "Vulkanbet", pattern: /(?:^|[^a-z0-9])vulkan[\s._-]?bet(?:[^a-z0-9]|$)/ },
];

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// Returns the brands mentioned in any text or URL: descriptions, titles, tags,
// panel copy, link URLs and image file names all feed the same haystack.
export function matchSponsors(texts: readonly (string | null | undefined)[]): Sponsor[] {
  const haystack = texts
    .filter((text): text is string => Boolean(text))
    .map((text) => decode(text).toLowerCase())
    .join("\n");
  if (!haystack) return [];
  return SPONSOR_BRANDS.filter((brand) => brand.pattern.test(haystack)).map(({ id, name }) => ({ id, name }));
}
