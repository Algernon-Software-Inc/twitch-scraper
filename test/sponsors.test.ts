import { expect, test } from "bun:test";
import { matchSponsors } from "../lib/sponsors";

test("matches Winline in plain text, domains and image file names", () => {
  expect(matchSponsors(["Спонсор выпуска — Winline"])).toEqual([{ id: "winline", name: "Winline", categories: ["betting"] }]);
  expect(matchSponsors(["https://ru.winline.ru/landing?utm=1"])).toEqual([{ id: "winline", name: "Winline", categories: ["betting"] }]);
  expect(matchSponsors(["https://cdn.example.com/winline.png"])).toEqual([{ id: "winline", name: "Winline", categories: ["betting"] }]);
  expect(matchSponsors(["winlinebet promo"])).toEqual([{ id: "winline", name: "Winline", categories: ["betting"] }]);
});

test("matches BetBoom in a panel link and in URL-encoded text", () => {
  expect(matchSponsors(["https://betboom.ru/link/93eSX8//?erid=KW2aPRY"])).toEqual([{ id: "betboom", name: "BetBoom", categories: ["betting"] }]);
  expect(matchSponsors(["bet%62oom.ru"])).toEqual([{ id: "betboom", name: "BetBoom", categories: ["betting"] }]);
});

test("returns every brand found, in dictionary order, once", () => {
  expect(matchSponsors(["Winline и BetBoom", "https://betboom.ru/winline"])).toEqual([
    { id: "winline", name: "Winline", categories: ["betting"] },
    { id: "betboom", name: "BetBoom", categories: ["betting"] },
  ]);
});

test("tags case and casino brands with every category they belong to", () => {
  expect(matchSponsors(["https://csgoroll.com"])).toEqual([
    { id: "csgoroll", name: "CSGORoll", categories: ["cases", "roulette", "upgrader"] },
  ]);
  expect(matchSponsors(["stake.com"])).toEqual([{ id: "stake", name: "Stake", categories: ["casino", "roulette"] }]);
});

test("does not match unrelated words", () => {
  expect(matchSponsors(["winner line", "betboomer", "notwinline"])).toEqual([]);
});

test("matches GGSel from a panel title, a tag, a command and its domain", () => {
  expect(matchSponsors(["GGSEL — промокод SALE"])).toEqual([{ id: "ggsel", name: "GGSel", categories: ["other"] }]);
  expect(matchSponsors(["!ggsel"]).map((s) => s.id)).toEqual(["ggsel"]);
  expect(matchSponsors(["ggsel"]).map((s) => s.id)).toEqual(["ggsel"]);
  expect(matchSponsors(["https://ggsel.net/catalog?erid=1"]).map((s) => s.id)).toEqual(["ggsel"]);
  expect(matchSponsors(["ggselect"])).toEqual([]);
});

test("matches buster's panel sponsors, not the shortener", () => {
  expect(matchSponsors(["https://lis-skins.short.gy/TW-BUSTER"]).map((s) => s.id)).toEqual(["lisskins"]);
  expect(matchSponsors(["https://www.playdeltaforce.com/en/"]).map((s) => s.id)).toEqual(["playdeltaforce"]);
  expect(matchSponsors(["http://majestic-rp.ru/buster?utm_erid="]).map((s) => s.id)).toEqual(["majestic"]);
});

test("matches russia.online and its Russian name", () => {
  expect(matchSponsors(["https://russia.online/sasavot"]).map((s) => s.id)).toEqual(["russiaonline"]);
  expect(matchSponsors(["Россия Онлайн — масштабный проект"]).map((s) => s.id)).toEqual(["russiaonline"]);
  expect(matchSponsors(["russiaonline.example"]).map((s) => s.id)).toEqual([]);
});

test("matches Yandex services, not the ad-registry redirector", () => {
  expect(matchSponsors(["https://education.yandex.ru/edu-portal/mathsday?utm_source=twitch"]).map((s) => s.id)).toEqual(["yandex"]);
  expect(matchSponsors(["https://yandex.ru/plus"]).map((s) => s.id)).toEqual(["yandex"]);
  expect(matchSponsors(["https://sba.yandex.ru/redirect?url=https%3A%2F%2Fgosuslugi.ru%2Fsnet%2Fx"]).map((s) => s.id)).toEqual([]);
  expect(matchSponsors(["https://gosuslugi.ru/snet/67aad4d175b36e054ef49a2f?clckid=3"]).map((s) => s.id)).toEqual([]);
});

test("matches the distinct campaigns from Krat0nTV's Twitch panels", () => {
  expect(matchSponsors([
    "https://betboom.ru/link/zkqcWo/",
    "https://okko.tv/s/14bf?Erid=one",
    "https://okko.tv/s/14bd?Erid=two",
    "https://okko.tv/s/14kr?Erid=three",
    "https://fy7t.adj.st/external?adj_redirect=https%3A%2F%2Flavka.yandex.ru%2F",
    "http://www.sberbank.com/sms/paysmile?utm_source=yandex",
  ]).map(({ id }) => id)).toEqual(["betboom", "yandex", "okko", "sber"]);
  expect(matchSponsors(["Сбер или Тбанк", "https://sberbank.ru/transfer", "https://okko.tv/movie/example"])).toEqual([]);
});

test("matches the Aim Market promo panel without matching unrelated names", () => {
  const expected = [{ id: "aimmarket", name: "Aim Market", categories: ["skins" as const] }];
  expect(matchSponsors(["ПРОДАЖА\\ПОКУПКА СКИНОВ CS2\nhttps://aim.market/p/EXTRIM"])).toEqual(expected);
  expect(matchSponsors(["Промокод Aim Market"])).toEqual(expected);
  expect(matchSponsors(["claim.market", "aim marketing"])).toEqual([]);
});

test("recognizes missing platforms from Twitch panels and verified marketplace domains", () => {
  const cases = [
    ["!topskin https://topskins.one/utm/meltery", "topskin", "cases"],
    ["https://playjabka.com/0aLiJ64q9Q\nhttps://jabka.to/", "jabka", "cases"],
    ["https://10k.win/b/buster", "winline", "betting"],
    ["https://buff.163.com/market/csgo", "buff163", "skins"],
    ["https://buff.market/", "buffmarket", "skins"],
    ["https://market.csgo.com/", "marketcsgo", "skins"],
    ["https://app.skin.land/market/csgo/", "skinland", "skins"],
    ["https://csgo.net/upgrade", "csgonet", "upgrader"],
    ["https://ninjacase.org/", "ninjacase", "cases"],
    ["https://ninjacase.org/upgrade", "ninjacase", "upgrader"],
    ["https://csgo.net/case/Ninjacase", "csgonet", "cases"],
    ["https://fastcase.club/?ref=creator", "fastcase", "cases"],
    ["https://fastcase.gg/", "fastcase", "cases"],
    ["https://thunderpick.io/esports", "thunderpick", "betting"],
    ["https://www.eneba.com/us/become-affiliate", "eneba", "other"],
    ["https://gta5rp.com/?promo=creator", "gta5rp", "other"],
  ] as const;
  for (const [evidence, id, category] of cases) {
    expect(matchSponsors([evidence]).map((s) => [s.id, s.categories.includes(category)])).toEqual([[id, true]]);
  }
  expect(matchSponsors([
    "trade on the white market", "https://fake-csgo.net/", "https://skin.place.example/",
    "https://redirect.appmetrica.yandex.com/serve/894519254546720673",
    "https://sba.yandex.ru/redirect", "https://eneba.com@not-eneba.example",
    "Playing GTA 5 RP tonight", "https://gta5rp.com.example/",
    "https://fastcase.club.example/",
  ])).toEqual([]);
});
