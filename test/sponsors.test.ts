import { expect, test } from "bun:test";
import { matchSponsors } from "../lib/sponsors";

test("matches Winline in plain text, domains and image file names", () => {
  expect(matchSponsors(["Спонсор выпуска — Winline"])).toEqual([{ id: "winline", name: "Winline" }]);
  expect(matchSponsors(["https://ru.winline.ru/landing?utm=1"])).toEqual([{ id: "winline", name: "Winline" }]);
  expect(matchSponsors(["https://cdn.example.com/winline.png"])).toEqual([{ id: "winline", name: "Winline" }]);
  expect(matchSponsors(["winlinebet promo"])).toEqual([{ id: "winline", name: "Winline" }]);
});

test("matches BetBoom in a panel link and in URL-encoded text", () => {
  expect(matchSponsors(["https://betboom.ru/link/93eSX8//?erid=KW2aPRY"])).toEqual([{ id: "betboom", name: "BetBoom" }]);
  expect(matchSponsors(["bet%62oom.ru"])).toEqual([{ id: "betboom", name: "BetBoom" }]);
});

test("returns every brand found, in dictionary order, once", () => {
  expect(matchSponsors(["Winline и BetBoom", "https://betboom.ru/winline"])).toEqual([
    { id: "winline", name: "Winline" },
    { id: "betboom", name: "BetBoom" },
  ]);
});

test("does not match unrelated words", () => {
  expect(matchSponsors(["winner line", "betboomer", "notwinline"])).toEqual([]);
});
