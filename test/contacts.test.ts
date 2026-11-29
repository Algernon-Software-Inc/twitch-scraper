import { expect, test } from "bun:test";
import { extractContacts } from "../lib/contacts";
import type { ContactKind } from "../lib/types";

const kinds = (text: string) => extractContacts([{ text }]).map((contact) => contact.kind);

test("extracts email, Telegram channel and direct-message links separately", () => {
  const contacts = extractContacts([
    {
      text: "По вопросам сотрудничества: offers@example.ru или https://t.me/praden?direct / t.me/praden",
    },
  ]);
  expect(contacts.filter((contact) => contact.kind === "email").map((contact) => contact.value)).toEqual(["offers@example.ru"]);
  expect(contacts.filter((contact) => contact.kind === "telegram").map((contact) => [contact.value, contact.direct ?? false])).toEqual([
    ["https://t.me/praden", false],
    ["https://t.me/praden?direct", true],
  ]);
});

test("extracts every supported platform from panel text and link URLs", () => {
  const text = [
    "https://discord.gg/abc123",
    "https://vk.com/example",
    "https://www.youtube.com/@example",
    "https://boosty.to/example",
    "https://www.donationalerts.com/r/example",
    "https://memealerts.com/example",
    "https://www.instagram.com/example/",
    "https://www.tiktok.com/@example",
    "https://kick.com/example",
    "https://vkplay.live/example",
    "https://steamcommunity.com/id/example",
  ].join("\n");
  expect(kinds(text)).toEqual(([
    "discord",
    "vk",
    "youtube",
    "boosty",
    "donationalerts",
    "memealerts",
    "instagram",
    "tiktok",
    "kick",
    "vkplay",
    "steam",
  ] as ContactKind[]));
});

test("only descriptions contribute a generic website, and Twitch infrastructure is ignored", () => {
  const panel = extractContacts([{ text: "https://example.com/shop https://panels.twitch.tv/panel-1" }]);
  expect(panel.filter((contact) => contact.kind === "website")).toEqual([]);

  const description = extractContacts([
    { text: "Сайт: https://example.com/shop и https://panels.twitch.tv/panel-1", website: true },
  ]);
  expect(description.filter((contact) => contact.kind === "website").map((contact) => contact.value)).toEqual(["https://example.com/shop"]);
});

test("keeps one contact per kind and value, and labels social links", () => {
  const contacts = extractContacts([
    { text: "https://t.me/example", label: "Telegram" },
    { text: "https://t.me/example", label: "Другая подпись" },
  ]);
  expect(contacts).toEqual([{ kind: "telegram", value: "https://t.me/example", label: "Telegram" }]);
});

test("reads a bare @handle only when it follows a Telegram marker", () => {
  expect(extractContacts([{ text: "тг @nenormisova" }]).map((contact) => contact.value)).toEqual(["https://t.me/nenormisova"]);
  expect(extractContacts([{ text: "@durov" }])).toEqual([]);
});
