import { expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { claimProfiles, claimScan, commitPage, indexChanged, initializeIndex, readIndex, requestScope, saveProfiles, type Query } from "../lib/channelIndex";
import { applyFilters, DEFAULT_FILTERS } from "../lib/dashboard";
import type { Stream } from "../lib/types";

const stream = (id: number): Stream => ({ id: String(id), login: `login${id}`, name: `Streamer ${id}`, live: true,
  viewers: id % 40, language: "ru", title: "Live", startedAt: "2026-11-01T00:00:00Z" });

async function database() {
  const db = new PGlite();
  const query: Query = async <T extends object>(statement: string, params?: (string | number | boolean | null)[]) =>
    (await db.query<T>(statement, params)).rows;
  await initializeIndex(query);
  return { db, query };
}

test("delivers all 10,000 indexed IDs, including tied viewer counts and known sponsor matches", async () => {
  const { db, query } = await database();
  try {
    const key = await requestScope(query, { game: "0", lang: "ru", days: 0 });
    for (let i = 0; i < 100; i++) {
      const lease = `page-${i}`;
      const run = (await claimScan(query, lease))!;
      await commitPage(query, run.id, lease, i === 99 ? [] : [{ game: "0", cursor: String(i + 1) }],
        Array.from({ length: 100 }, (_, j) => stream(i * 100 + j)), false);
    }
    const jobs = await claimProfiles(query, "profile");
    await saveProfiles(query, "profile", [{ id: jobs[0]!.id, complete: true, evidence: [],
      facts: { followers: 123, contacts: [], sponsors: [{ id: "sponsor", name: "Sponsor", categories: ["other"] }] } }]);
    const timings: number[] = [];
    for (let sample = 0; sample < (process.env.INDEX_BENCHMARK === "1" ? 100 : 1); sample++) {
      const start = performance.now();
      let page = await readIndex(query, key);
      expect(page.total).toBe(10_000);
      expect(page.streams.length).toBe(100);
      expect(page.complete).toBe(true);
      const rows = [...page.streams];
      while (page.next) {
        page = await readIndex(query, key, page.run!, page.revision, page.next);
        rows.push(...page.streams);
      }
      const ids = new Set(rows.map((row) => Number(row.id)));
      expect(ids.size).toBe(10_000);
      expect(rows.length).toBe(10_000);
      expect([...ids].every((id) => Number.isInteger(id) && id >= 0 && id < 10_000)).toBe(true);
      const matches = applyFilters(rows, { ...DEFAULT_FILTERS, sponsors: new Set(["any"]) }).shown;
      expect(matches.map(({ id, followers }) => [id, followers])).toEqual([[jobs[0]!.id, 123]]);
      timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    console.info(`10k indexed rows (DB + application filtering, no HTTP): median ${Math.round(timings[Math.ceil(timings.length * .5) - 1]!)} ms, p95 ${Math.round(timings[Math.ceil(timings.length * .95) - 1]!)} ms (${timings.length} samples)`);
  } finally {
    await db.close();
  }
}, 120_000);

test("expired scan leases resume from the committed cursor and partial profiles do not erase existing facts", async () => {
  const { db, query } = await database();
  try {
    const key = await requestScope(query, { game: "0", lang: "ru", days: 0 });
    const first = (await claimScan(query, "first"))!;
    await commitPage(query, first.id, "first", [{ game: "0", cursor: "saved" }], [stream(1)], false);
    const progress = await readIndex(query, key, undefined, undefined, undefined, { run: null, cursor: "0" });
    expect(progress.updatedAt).toBeNull();
    expect(progress.streams.map(({ id }) => id)).toEqual(["1"]);
    await claimScan(query, "interrupted");
    await query("update channel_runs set due_at = now() - interval '1 second'");
    const resumed = (await claimScan(query, "resumed"))!;
    expect(resumed.tasks[0]?.cursor).toBe("saved");
    await commitPage(query, first.id, "interrupted", [], [stream(9)], false);
    await commitPage(query, resumed.id, "resumed", [], [stream(1), stream(2)], false);
    const since = await readIndex(query, key, undefined, undefined, undefined, { run: first.id, cursor: progress.progress!.cursor });
    expect(since.streams.map(({ id }) => id)).toEqual(["1", "2"]);
    expect(since.total).toBe(2);
    expect((await readIndex(query, key)).streams.every((row) => row.profilePending)).toBe(true);
    await claimProfiles(query, "before");
    await saveProfiles(query, "before", [{ id: "1", complete: true, evidence: [],
      facts: { followers: 55, contacts: [], sponsors: [{ id: "sponsor", name: "Sponsor", categories: ["other"] }] } }]);
    const previous = await readIndex(query, key);
    expect(previous.streams.map(({ id }) => id)).toEqual(["2", "1"]);
    await query("update channel_runs set finished_at = now() - interval '6 minutes'");
    const refresh = (await claimScan(query, "refresh"))!;
    await commitPage(query, refresh.id, "refresh", [{ game: "0", cursor: "next" }], [stream(3)], false);
    expect(await indexChanged(query, key, previous.run!, previous.revision)).toBe(false);
    await query("update channel_jobs set due_at = now() - interval '1 second'");
    await claimProfiles(query, "retry");
    await saveProfiles(query, "retry", [{ id: "1", complete: false, evidence: [], facts: { followers: null, contacts: [], sponsors: [] } }]);
    const current = await readIndex(query, key);
    expect(current.run).toBe(previous.run);
    expect(current.streams.find(({ id }) => id === "1")).toMatchObject({ followers: 55, profileChecked: false, sponsors: [{ id: "sponsor" }] });
    expect(current.streams.every((row) => !row.profilePending)).toBe(true);
    expect(await indexChanged(query, key, previous.run!, previous.revision)).toBe(true);
    const pinned = await readIndex(query, key, previous.run!, previous.revision);
    expect(pinned.streams.find(({ id }) => id === "1")?.profileChecked).toBe(true);
    const publishing = (await claimScan(query, "publish"))!;
    await commitPage(query, publishing.id, "publish", [], [stream(4)], false);
    expect(await indexChanged(query, key, current.run!, current.revision)).toBe(true);
  } finally {
    await db.close();
  }
}, 30_000);
