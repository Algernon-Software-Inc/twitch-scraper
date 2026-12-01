import type { Sponsor, SponsorCategory } from "./types";

export const SPONSOR_CATEGORIES: readonly SponsorCategory[] = ["casino", "roulette", "upgrader", "cases", "betting", "skins", "crowdfunding", "other"];

export const SPONSOR_CATEGORY_LABELS: Record<SponsorCategory, string> = {
  casino: "Casino",
  roulette: "Roulette",
  upgrader: "Upgrader",
  cases: "Cases",
  betting: "Betting",
  skins: "Skins",
  crowdfunding: "Crowdfunding",
  other: "Other",
};

type Brand = Sponsor & { pattern: RegExp };

// Brand tokens are matched on the lowercased, URL-decoded haystack. Boundaries
// keep `betboom` out of ordinary words; generic names require a domain.
const word = (token: string) => new RegExp(`(?:^|[^a-z0-9])${token}(?:[^a-z0-9]|$)`);
// Require a whole host for names that overlap ordinary language or other brands.
const domain = (host: string) => new RegExp(`(?:^|[^a-z0-9.@-])(?:[a-z0-9-]+\\.)*(?:${host})(?![a-z0-9.@-])`);
const brand = (id: string, name: string, pattern: RegExp, categories: SponsorCategory[]): Brand => ({
  id,
  name,
  pattern,
  categories,
});

export const SPONSOR_BRANDS: readonly Brand[] = [
  // Casino / crypto casino
  brand("stake", "Stake", word("stake\\.(?:com|bet|casino|us)"), ["casino", "roulette"]),
  brand("roobet", "Roobet", word("roobet"), ["casino", "roulette"]),
  brand("bcgame", "BC.Game", word("bc\\.game"), ["casino", "roulette"]),
  brand("rollbit", "Rollbit", word("rollbit"), ["casino", "roulette", "upgrader"]),
  brand("duelbits", "Duelbits", word("duelbits"), ["casino", "roulette", "upgrader"]),
  brand("shuffle", "Shuffle", word("shuffle\\.(?:com|us)"), ["casino", "roulette"]),
  brand("gamdom", "Gamdom", word("gamdom"), ["casino", "roulette"]),
  brand("betfury", "Betfury", word("betfury"), ["casino", "roulette"]),
  brand("vave", "Vave", word("vave\\.com"), ["casino"]),
  brand("500casino", "500 Casino", word("500[\\s_.-]?casino"), ["casino"]),
  brand("bitcasino", "Bitcasino", word("bitcasino"), ["casino"]),
  brand("fortunejack", "FortuneJack", word("fortunejack"), ["casino"]),
  brand("bitstarz", "BitStarz", word("bitstarz"), ["casino"]),
  brand("mbit", "mBit", word("mbit"), ["casino"]),
  brand("7bitcasino", "7Bit Casino", word("7bit[\\s_.-]?casino"), ["casino"]),
  brand("joycasino", "Joycasino", word("joycasino"), ["casino"]),
  brand("casinox", "Casino-X", word("casino[\\s_.-]?x"), ["casino"]),
  brand("freshcasino", "Fresh Casino", word("fresh[\\s_.-]?casino"), ["casino"]),
  brand("slotozal", "Slotozal", word("slotozal"), ["casino"]),
  brand("playfortuna", "Play Fortuna", word("playfortuna"), ["casino"]),
  brand("solcasino", "Sol Casino", word("sol[\\s_.-]?casino"), ["casino"]),
  brand("izzicasino", "Izzi Casino", word("izzi[\\s_.-]?casino"), ["casino"]),
  brand("legzo", "Legzo", word("legzo"), ["casino"]),
  brand("vodkacasino", "Vodka Casino", word("vodka[\\s_.-]?casino"), ["casino"]),
  brand("catcasino", "Cat Casino", word("cat[\\s_.-]?casino"), ["casino"]),
  brand("kentcasino", "Kent Casino", word("kent[\\s_.-]?casino"), ["casino"]),
  brand("daddycasino", "Daddy Casino", word("daddy[\\s_.-]?casino"), ["casino"]),
  brand("gizbo", "Gizbo", word("gizbo"), ["casino"]),
  brand("bandacasino", "Banda Casino", word("banda[\\s_.-]?casino"), ["casino"]),
  brand("starda", "Starda", word("starda"), ["casino"]),
  brand("7kcasino", "7K Casino", word("7k[\\s_.-]?casino"), ["casino"]),
  brand("arkada", "Arkada", word("arkada"), ["casino"]),
  brand("monro", "Monro", word("monro\\.(?:casino|com)"), ["casino"]),
  brand("riobet", "Riobet", word("riobet"), ["casino"]),
  brand("jetcasino", "Jet Casino", word("jet[\\s_.-]?casino"), ["casino"]),
  brand("joz", "Joz", word("joz\\.(?:casino|com)"), ["casino"]),
  brand("volna", "Volna", word("volna\\.(?:casino|com)"), ["casino"]),
  brand("1go", "1GO", word("1go"), ["casino"]),
  brand("booi", "Booi", word("booi"), ["casino"]),
  brand("rox", "Rox", word("rox\\.(?:casino|com)"), ["casino"]),
  brand("nomini", "Nomini", word("nomini"), ["casino"]),
  brand("wildfortune", "Wild Fortune", word("wild[\\s_.-]?fortune"), ["casino"]),
  brand("leovegas", "LeoVegas", word("leovegas"), ["casino"]),
  brand("mrgreen", "Mr Green", word("mr[\\s_.-]?green"), ["casino"]),
  brand("casumo", "Casumo", word("casumo"), ["casino"]),
  brand("luckydino", "LuckyDino", word("lucky[\\s_.-]?dino"), ["casino"]),
  brand("blaze", "Blaze", word("blaze\\.(?:com|bet|casino)"), ["casino", "roulette"]),

  // Roulette / case opening / skin upgrader
  brand("csgoroll", "CSGORoll", word("csgo[\\s_.-]?roll"), ["cases", "roulette", "upgrader"]),
  brand("csgoempire", "CSGOEmpire", word("csgo[\\s_.-]?empire"), ["cases", "roulette", "upgrader"]),
  brand("keydrop", "KeyDrop", word("keydrop"), ["cases", "roulette"]),
  brand("hellcase", "HellCase", word("hellcase"), ["cases"]),
  brand("casesgg", "Cases.gg", word("cases\\.gg"), ["cases"]),
  brand("clashgg", "Clash.gg", word("clash\\.gg"), ["cases"]),
  brand("casebattle", "CaseBattle", word("case[\\s_.-]?battle"), ["cases", "roulette"]),
  brand("skinclub", "SkinClub", word("skin[\\s_.-]?club"), ["cases", "upgrader"]),
  brand("upx", "Up-X", word("(?:up-x|upx\\.gg)"), ["upgrader", "roulette"]),
  brand("packdraw", "PackDraw", word("packdraw"), ["cases"]),
  brand("rustclash", "RustClash", word("rust[\\s_.-]?clash"), ["cases", "roulette"]),
  brand("rustroulette", "RustRoulette", word("rust[\\s_.-]?roulette"), ["roulette"]),
  brand("dropslive", "Drops.live", word("drops\\.live"), ["cases"]),
  brand("bloodycase", "BloodyCase", word("bloody[\\s_.-]?case"), ["cases"]),
  brand("topskin", "TopSkin", word("topskins?"), ["cases"]),
  brand("jabka", "Jabka", domain("(?:jabka\\.to|playjabka\\.com)"), ["cases"]),
  brand("skinbox", "Skinbox", word("skinbox"), ["cases"]),
  brand("forcedrop", "ForceDrop", word("forcedrop"), ["cases"]),
  brand("csgonet", "CSGO.NET", domain("csgo\\.net"), ["cases", "upgrader"]),
  brand("csgofast", "CSGOFAST", word("csgofast"), ["cases"]),
  brand("casehug", "CaseHug", word("casehug"), ["cases"]),
  brand("datdrop", "DatDrop", word("datdrop"), ["cases", "upgrader"]),
  brand("farmskins", "Farmskins", word("farmskins"), ["cases", "upgrader"]),
  brand("cscase", "CS Case", domain("cscase\\.com"), ["cases"]),
  brand("ninjacase", "NinjaCase", domain("ninjacase\\.org"), ["cases", "upgrader"]),
  brand("fastcase", "FastCase", domain("fastcase\\.(?:club|gg)"), ["cases"]),

  // Bookmakers / betting
  brand("winline", "Winline", /(?:^|[^a-z0-9])win[\s_-]?line(?:bet)?(?:[^a-z0-9]|$)|(?:^|[^a-z0-9.-])10k\.win\/b\//, ["betting"]),
  brand("betboom", "BetBoom", word("bet[\\s_-]?boom"), ["betting"]),
  brand("1win", "1win", word("1win"), ["betting", "casino"]),
  brand("1xbet", "1xBet", word("1x[\\s_-]?bet"), ["betting"]),
  brand("pari", "Pari", word("pari\\.(?:ru|com)"), ["betting"]),
  brand("parimatch", "Parimatch", word("pari[\\s_-]?match"), ["betting"]),
  brand("fonbet", "Fonbet", word("(?:fon[\\s_-]?bet|fnbt\\.link)"), ["betting"]),
  brand("ligastavok", "Ligastavok", word("liga[\\s_-]?stavok"), ["betting"]),
  brand("betcity", "Betcity", word("bet[\\s_-]?city"), ["betting"]),
  brand("melbet", "Melbet", word("mel[\\s_-]?bet"), ["betting", "casino"]),
  brand("mostbet", "Mostbet", word("most[\\s_-]?bet"), ["betting", "casino"]),
  brand("marathonbet", "Marathonbet", word("marathon[\\s_-]?bet"), ["betting"]),
  brand("zenitbet", "Zenitbet", word("zenit[\\s_-]?bet"), ["betting"]),
  brand("baltbet", "Baltbet", word("balt[\\s_-]?bet"), ["betting"]),
  brand("olimpbet", "Olimpbet", word("olimp[\\s_-]?bet"), ["betting"]),
  brand("ggbet", "GG.Bet", word("gg[\\s._-]?bet"), ["betting"]),
  brand("ggkod", "GGKod", word("gg[\\s._-]?kod"), ["betting"]),
  brand("leon", "Leon", word("(?:leon(?:bet|bets)?\\.(?:ru|com)|leonbets?)"), ["betting"]),
  brand("betway", "Betway", word("bet[\\s_-]?way"), ["betting"]),
  brand("vulkanbet", "Vulkanbet", word("vulkan[\\s._-]?bet"), ["betting", "casino"]),
  brand("pinnacle", "Pinnacle", word("pinnacle"), ["betting"]),
  brand("betwinner", "Betwinner", word("betwinner"), ["betting", "casino"]),
  brand("22bet", "22Bet", word("22[\\s_-]?bet"), ["betting", "casino"]),
  brand("888starz", "888starz", word("888[\\s_-]?starz"), ["betting", "casino"]),
  brand("betsson", "Betsson", word("betsson"), ["betting", "casino"]),
  brand("unibet", "Unibet", word("unibet"), ["betting", "casino"]),
  brand("williamhill", "William Hill", word("william[\\s_-]?hill"), ["betting"]),
  brand("draftkings", "DraftKings", word("draft[\\s_-]?kings"), ["betting"]),
  brand("fanduel", "FanDuel", word("fan[\\s_-]?duel"), ["betting"]),
  brand("bet365", "bet365", word("bet365"), ["betting"]),
  brand("bwin", "bwin", word("bwin"), ["betting"]),
  brand("tennisi", "Tennisi", word("tennisi"), ["betting"]),
  brand("bettery", "Bettery", word("bettery"), ["betting"]),
  brand("favbet", "Favbet", word("favbet"), ["betting", "casino"]),
  brand("vbet", "Vbet", word("vbet\\.(?:com|ru)"), ["betting"]),
  brand("maxbet", "Maxbet", word("maxbet\\.(?:com|ru)"), ["betting"]),
  brand("admiralbet", "Admiralbet", word("admiral[\\s_-]?bet"), ["betting", "casino"]),
  brand("meridianbet", "Meridianbet", word("meridian[\\s_-]?bet"), ["betting"]),
  brand("mozzart", "Mozzart", word("mozzart"), ["betting"]),
  brand("superbet", "Superbet", word("superbet"), ["betting"]),
  brand("betano", "Betano", word("betano"), ["betting"]),
  brand("betmgm", "BetMGM", word("betmgm"), ["betting", "casino"]),
  brand("caesars", "Caesars", word("caesars\\.(?:com|sportsbook|casino)"), ["casino"]),
  brand("pinup", "Pin-Up", word("pin[\\s_.-]?up"), ["betting", "casino"]),
  brand("thunderpick", "Thunderpick", word("thunderpick"), ["betting", "casino"]),
  brand("sportsbetio", "Sportsbet.io", domain("sportsbet\\.io"), ["betting", "casino"]),

  // Skin marketplaces
  brand("csmoney", "CS.MONEY", word("cs\\.money"), ["skins"]),
  brand("aimmarket", "Aim Market", word("aim[\\s.-]+market"), ["skins"]),
  brand("skinport", "Skinport", word("skinport"), ["skins"]),
  brand("dmarket", "DMarket", word("dmarket"), ["skins"]),
  brand("csfloat", "CSFloat", word("csfloat"), ["skins"]),
  brand("skinsmonkey", "SkinsMonkey", word("skinsmonkey"), ["skins"]),
  brand("waxpeer", "Waxpeer", word("waxpeer"), ["skins"]),
  brand("buff163", "Buff163", /(?:^|[^a-z0-9])buff163(?:[^a-z0-9]|$)|(?:^|[^a-z0-9.-])buff\.163\.com(?![a-z0-9.-])/, ["skins"]),
  brand("mannco", "Mannco.store", word("mannco\\.store"), ["skins"]),
  brand("scraptf", "Scrap.tf", word("scrap\\.tf"), ["skins"]),
  brand("swapgg", "Swap.gg", word("swap\\.gg"), ["skins"]),
  brand("bitskins", "BitSkins", word("bitskins"), ["skins"]),
  brand("skinbaron", "SkinBaron", word("skinbaron"), ["skins"]),
  brand("tradeit", "Tradeit.gg", word("tradeit\\.gg"), ["skins"]),
  brand("lisskins", "Lis-Skins", word("lis[\\s_.-]?skins"), ["skins"]),
  brand("avanmarket", "Avan.Market", domain("avan\\.market"), ["skins"]),
  brand("buffmarket", "Buff.Market", domain("buff\\.market"), ["skins"]),
  brand("c5game", "C5Game", word("c5game"), ["skins"]),
  brand("csdeals", "CS.Deals", domain("cs\\.deals"), ["skins"]),
  brand("cstrade", "CS.Trade", domain("cs\\.trade"), ["skins"]),
  brand("ecosteam", "EcoSteam", domain("ecosteam\\.cn"), ["skins"]),
  brand("haloskins", "HaloSkins", word("haloskins"), ["skins"]),
  brand("itrade", "iTrade.gg", domain("itrade\\.gg"), ["skins"]),
  brand("marketcsgo", "Market.CSGO", domain("market\\.csgo\\.com"), ["skins"]),
  brand("pirateswap", "PirateSwap", word("pirateswap"), ["skins"]),
  brand("rapidskins", "RapidSkins", word("rapidskins"), ["skins"]),
  brand("shadowpay", "ShadowPay", word("shadowpay"), ["skins"]),
  brand("sih", "SIH", domain("sih\\.app"), ["skins"]),
  brand("skinland", "Skin.Land", domain("skin\\.land"), ["skins"]),
  brand("skinplace", "Skin.Place", domain("skin\\.place"), ["skins"]),
  brand("skinflow", "Skinflow", domain("skinflow\\.gg"), ["skins"]),
  brand("skinscom", "Skins.com", domain("skins\\.com"), ["skins"]),
  brand("skinswap", "SkinSwap", domain("skinswap\\.com"), ["skins"]),
  brand("skinvault", "Skinvault", domain("skinvault\\.gg"), ["skins"]),
  brand("whitemarket", "White.Market", domain("white\\.market"), ["skins"]),
  brand("youpin898", "YouPin898", word("youpin898"), ["skins"]),

  // Game key / account marketplaces
  brand("ggsel", "GGSel", word("ggsel"), ["other"]),
  brand("eneba", "Eneba", domain("eneba\\.com"), ["other"]),
  brand("g2a", "G2A", domain("g2a\\.com"), ["other"]),
  brand("kinguin", "Kinguin", domain("kinguin\\.net"), ["other"]),

  // Game / server advertising
  brand("playdeltaforce", "Delta Force", word("(?:play)?delta[\\s_.-]?force"), ["other"]),
  brand("majestic", "Majestic RP", word("majestic[\\s_.-]?(?:rp|games)"), ["other"]),
  brand("gta5rp", "GTA5RP", domain("gta5rp\\.com"), ["other"]),
  brand("russiaonline", "Россия Онлайн", word("(?:russia\\.online|россия[\\s_-]?онлайн)"), ["other"]),
  // Tracking and ad-registry hosts are intermediaries, not the advertiser.
  brand("yandex", "Yandex", /(?:^|[^a-z0-9.@-])(?!(?:[a-z0-9-]+\.)*(?:sba|appmetrica)\.yandex\.)(?:[a-z0-9-]+\.)*yandex\.(?:ru|com)(?![a-z0-9.@-])/, ["other"]),
  // Match campaign links, not ordinary streaming recommendations or bank transfer details.
  brand("okko", "Okko", /https?:\/\/(?:www\.)?okko\.tv\/(?:s\/[a-z0-9]+(?=[/?#\s]|$)|[^\s]*[?&]erid=[a-z0-9])/, ["other"]),
  brand("sber", "Sber", /https?:\/\/(?:www\.)?(?:sberbank\.(?:com|ru)|sber\.ru)\/sms\/paysmile(?=[/?#\s]|$)/, ["other"]),
  brand("gamersupps", "GamerSupps", word("gamer[\\s_-]?supps"), ["other"]),

  // Crowdfunding / subscriptions
  brand("boosty", "Boosty", word("boosty(?:\\.to)?"), ["crowdfunding"]),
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
  return SPONSOR_BRANDS.filter((brand) => brand.pattern.test(haystack)).map(({ id, name, categories }) => ({
    id,
    name,
    categories: [...categories],
  }));
}

// Merges known brands with auto-discovered domains, keeping the first (curated) entry
// when two ids or names normalize to the same brand.
export function mergeSponsors(...groups: readonly (readonly Sponsor[])[]): Sponsor[] {
  const merged = new Map<string, Sponsor>();
  const labels = new Set<string>();
  for (const group of groups) {
    for (const sponsor of group) {
      const label = sponsor.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (merged.has(sponsor.id) || (label && labels.has(label))) continue;
      merged.set(sponsor.id, sponsor);
      if (label) labels.add(label);
    }
  }
  return [...merged.values()];
}

// `any`, `category:casino`, `brand:winline` — the values the dashboard filter and URL use.
function matchesSponsorToken(sponsors: readonly Sponsor[], token: string): boolean {
  if (token === "any") return sponsors.length > 0;
  if (token.startsWith("category:")) {
    const category = token.slice("category:".length) as SponsorCategory;
    return sponsors.some((sponsor) => sponsor.categories.includes(category));
  }
  if (token.startsWith("brand:")) {
    const id = token.slice("brand:".length);
    return sponsors.some((sponsor) => sponsor.id === id);
  }
  return true;
}

// Nothing selected means no filtering; otherwise a streamer matches if any selected token does.
export function matchesSponsorFilter(sponsors: readonly Sponsor[], filter: ReadonlySet<string>): boolean {
  if (!filter.size) return true;
  return [...filter].some((token) => matchesSponsorToken(sponsors, token));
}
