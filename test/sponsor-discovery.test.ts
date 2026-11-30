import { expect, test } from "bun:test";
import { discoverSponsors } from "../lib/sponsor-discovery";
import { mergeSponsors } from "../lib/sponsors";
import type { Sponsor } from "../lib/types";

test("discovers an unknown casino domain from erid and Russian copy", () => {
  expect(discoverSponsors([{ text: "КАЗИНО https://ru.newcasino.ru/promo?erid=abc123" }])).toEqual([
    { id: "newcasino.ru", name: "Newcasino", categories: ["casino"], discovered: true },
  ]);
});

test("discovers an unknown betting domain from an affiliate path and copy", () => {
  expect(discoverSponsors([{ text: "Букмекер: https://sportsbook.example/go/42" }])).toEqual([
    { id: "sportsbook.example", name: "Sportsbook", categories: ["betting"], discovered: true },
  ]);
});

test("erid alone tags an opaque domain as other", () => {
  expect(discoverSponsors([{ text: "https://sponsor.example/?erid=xyz" }])).toEqual([
    { id: "sponsor.example", name: "Sponsor", categories: ["other"], discovered: true },
  ]);
});

test("skips known brands, platforms, shorteners and personal links", () => {
  expect(discoverSponsors([{ text: "https://betboom.ru/link/abc?erid=1" }])).toEqual([]);
  expect(discoverSponsors([{ text: "https://www.donationalerts.com/r/example" }])).toEqual([]);
  expect(discoverSponsors([{ text: "https://taplink.cc/example" }])).toEqual([]);
  expect(discoverSponsors([{ text: "https://nixjke.ru/" }])).toEqual([]);
  expect(discoverSponsors([{ text: "https://example.com/link/abc" }])).toEqual([]);
});

test("does not turn a description's casino word into a sponsor without a signal", () => {
  expect(discoverSponsors([{ text: "казино https://personal-site.example/", website: true }])).toEqual([]);
});

test("skips a streamer's own domain", () => {
  expect(discoverSponsors([{ text: "https://caseoh.com/?erid=1" }], { login: "caseoh247", name: "CaseOh" })).toEqual([]);
});

test("skips a charity domain even with an affiliate-looking path", () => {
  expect(discoverSponsors([{ text: "https://betterplace.org/go/1" }])).toEqual([]);
});

test("merging keeps the curated entry and drops a duplicate discovered brand", () => {
  const curated: Sponsor = { id: "winline", name: "Winline", categories: ["betting"] };
  const discovered: Sponsor = { id: "winline.ru", name: "Winline", categories: ["betting"], discovered: true };
  expect(mergeSponsors([curated], [discovered])).toEqual([curated]);
});

test("does not report a shortener subdomain as a sponsor", () => {
  expect(discoverSponsors([{ text: "https://lis-skins.short.gy/TW-BUSTER" }])).toEqual([]);
});

test("does not split a donation rank and username into a bare domain", () => {
  expect(
    discoverSponsors([{ text: "109.девушка смита(лоракс) - 162,75 рублей\n75.bettysqqq - 433,71 рублей" }]),
  ).toEqual([]);
});

test("still finds a bare domain followed by punctuation", () => {
  expect(discoverSponsors([{ text: "Крути рулетку: ruletka.gg," }])).toEqual([
    { id: "ruletka.gg", name: "Ruletka", categories: ["roulette"], discovered: true },
  ]);
});

test("finds tagged ads regardless of ERID casing and attributes Adjust links to the destination", () => {
  const target = encodeURIComponent("https://grocery.example/offer");
  expect(discoverSponsors([
    { text: "https://store.example/special?Erid=code" },
    { text: `https://campaign.adj.st/external?adj_redirect=${target}&adj_deeplink_js=1?Erid=code` },
    { text: "https://campaign.adj.st/external?ERID=code" },
    { text: "https://ordinary.example/special?ERID=" },
    { text: "https://redirect.appmetrica.yandex.com/serve/campaign?erid=code" },
  ]).map(({ id }) => id)).toEqual(["store.example", "grocery.example"]);
});
