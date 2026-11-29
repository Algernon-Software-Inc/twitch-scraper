import { expect, test } from "bun:test";
import { telegramFromDescription } from "../lib/telegram";

test("extracts and normalizes Telegram links", () => {
  expect(telegramFromDescription("Contact: https://t.me/durov for business")).toBe("https://t.me/durov");
  expect(telegramFromDescription("t.me/my_channel, DM me")).toBe("https://t.me/my_channel");
  expect(telegramFromDescription("https://telegram.me/my_channel")).toBe("https://t.me/my_channel");
  expect(telegramFromDescription("https://t.me/+AbCdEf123")).toBe("https://t.me/+AbCdEf123");
  expect(telegramFromDescription("tg://resolve?domain=my_channel")).toBe("https://t.me/my_channel");
});

test("returns null when there is no Telegram link", () => {
  expect(telegramFromDescription("")).toBeNull();
  expect(telegramFromDescription(null)).toBeNull();
  expect(telegramFromDescription("@durov only a handle")).toBeNull();
  expect(telegramFromDescription("https://telegram.org/")).toBeNull();
});
