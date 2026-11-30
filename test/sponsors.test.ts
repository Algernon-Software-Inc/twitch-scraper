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
