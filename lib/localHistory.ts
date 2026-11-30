// Browser-side fallback for the opened-streamers history, used when the server has no database
// (a Vercel deployment with nothing connected). It is per browser, not shared across devices.
import type { Stream } from "./types";

const KEY = "opened-streamers";

type Entry = { login: string; name: string; via: string; count: number; lastOpenedAt: string };

function read(): Record<string, Entry> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, Entry>) : {};
  } catch {
    return {};
  }
}

export const localOpenedIds = (): string[] => Object.keys(read());

export function removeLocalOpen(id: string) {
  const all = read();
  delete all[id];
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function recordLocalOpen(stream: Stream, via: string) {
  const all = read();
  all[stream.id] = {
    login: stream.login,
    name: stream.name,
    via,
    count: (all[stream.id]?.count ?? 0) + 1,
    lastOpenedAt: new Date().toISOString(),
  };
  localStorage.setItem(KEY, JSON.stringify(all));
}
