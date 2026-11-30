import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { claimProfiles, claimScan, commitPage, indexConnection, requestScope, saveProfiles, type ScanTask, type Scope } from "../lib/channelIndex";
import { ANY_CATEGORY_OFFLINE_PAGES, OFFLINE_DAYS } from "../lib/dashboard";
import { HttpError } from "../lib/route";
import { categories, collectProfileFacts, collectRosterPage } from "../lib/twitch";
import type { Category } from "../lib/types";

const connection = indexConnection();
if (!connection) throw new Error("The index worker needs DATABASE_URL (or POSTGRES_URL) and DATA_SOURCE=helix.");
const query = await connection;
const stop = new AbortController();
process.on("SIGINT", () => stop.abort());
process.on("SIGTERM", () => stop.abort());
const seeds: Scope[] = (process.env.INDEX_SCOPES ?? "").split(";").filter(Boolean).map((value) => {
  const [game, lang, days, ...rest] = value.split("/");
  if (!game || !/^\d{1,20}$/.test(game) || lang === undefined || !/^(?:unknown|[a-z]{2,3}(?:-[a-z]{2,4})?)(?:,(?:unknown|[a-z]{2,3}(?:-[a-z]{2,4})?))*$|^$/.test(lang)
    || days === undefined || (days !== "0" && !OFFLINE_DAYS.some((day) => String(day) === days)) || rest.length) {
    throw new Error(`Invalid INDEX_SCOPES entry: ${value}`);
  }
  return { game, lang: [...new Set(lang.split(","))].sort().join(","), days: Number(days) };
});

let nextSeed = 0;
async function scanPage() {
  if (Date.now() >= nextSeed) {
    for (const scope of seeds) await requestScope(query, scope);
    nextSeed = Date.now() + 60_000;
  }
  const lease = randomUUID();
  const run = await claimScan(query, lease);
  if (!run) return false;
  const [task, ...remaining] = run.tasks;
  if (!task) throw new Error(`Scan ${run.id} has no tasks.`);
  const { scope } = run;
  const started = performance.now();
  try {
    const params = new URLSearchParams({ game_id: task.game, fast: "1" });
    if (task.cursor) params.set("after", task.cursor);
    if (task.offline) {
      params.set("offline", "1");
      params.set("days", String(scope.days));
      params.set("period", task.period!);
      params.set("sort", task.sort!);
      if (/^[a-z]{2,8}$/.test(scope.lang) && scope.lang !== "unknown") params.set("lang", scope.lang);
    } else if (scope.lang) params.set("lang", scope.lang);
    const page = await collectRosterPage(params);
    const streams = scope.lang && task.offline
      ? page.streams.filter((row) => scope.lang.split(",").includes(row.language || "unknown")) : page.streams;
    if (page.cursor && page.cursor === task.cursor) throw new HttpError(409, "Twitch repeated a cursor.");
    const capped = task.offline && scope.game === "0" && (task.pages ?? 0) + 1 >= ANY_CATEGORY_OFFLINE_PAGES;
    if (page.cursor && !capped) remaining.unshift({ ...task, cursor: page.cursor, pages: (task.pages ?? 0) + 1 });
    if (!page.cursor && !task.offline && scope.days) {
      const offline = (game: string, period: string, sort: string): ScanTask => ({ game, period, sort, offline: true });
      if (scope.game === "0") {
        const top = await (await categories(new URL("http://localhost/api/categories"))).json() as Category[];
        remaining.push(...top.map(({ id }) => offline(id, scope.days === 1 ? "day" : "week", "views")));
      } else {
        for (const period of scope.days === 1 ? ["day"] : ["day", "week"]) {
          for (const sort of ["time", "views"]) remaining.push(offline(scope.game, period, sort));
        }
      }
    }
    await commitPage(query, run.id, lease, remaining, streams, Boolean(scope.days));
    if (!remaining.length) console.info("channel scan published", { run: run.id, scope });
    else if (performance.now() - started > 2_000) console.info("slow channel page", { run: run.id, milliseconds: Math.round(performance.now() - started) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const invalidCursor = Boolean(task.cursor) && /HTTP 400|repeated a cursor/.test(message);
    const seconds = error instanceof HttpError && error.status === 429 ? Number(message.match(/in (\d+) seconds/)?.[1] ?? 60) : 30;
    await query(`update channel_runs set lease = null, due_at = now() + $3::integer * interval '1 second',
      abandoned = $4, finished_at = case when $4 then now() end where id = $1::bigint and lease = $2`, [run.id, lease, seconds, invalidCursor]);
    console.error("channel scan retry", { run: run.id, invalidCursor, message });
    if (error instanceof HttpError && error.status === 429) await sleep(seconds * 1000, undefined, { signal: stop.signal });
  }
  return true;
}

async function profileBatch() {
  const lease = randomUUID();
  const jobs = await claimProfiles(query, lease);
  if (!jobs.length) return false;
  const started = performance.now();
  const profiles = await collectProfileFacts(jobs.map(({ row }) => row));
  await saveProfiles(query, lease, profiles);
  const incomplete = profiles.length !== jobs.length || profiles.some(({ complete }) => !complete);
  if (incomplete && jobs.some(({ failures }) => failures >= 3)) {
    console.warn("channel profiles repeatedly incomplete", { ids: jobs.map(({ id }) => id), milliseconds: Math.round(performance.now() - started) });
  }
  return true;
}

async function run(work: () => Promise<boolean>) {
  while (!stop.signal.aborted) {
    try {
      if (await work()) continue;
      await sleep(1000, undefined, { signal: stop.signal });
    } catch (error) {
      if (stop.signal.aborted) return;
      console.error(error);
      await sleep(5000, undefined, { signal: stop.signal }).catch(() => {});
    }
  }
}

const profileWorkers = Number(process.env.COLLECTOR_PROFILE_WORKERS ?? 2);
if (!Number.isInteger(profileWorkers) || profileWorkers < 1 || profileWorkers > 8) {
  throw new Error("COLLECTOR_PROFILE_WORKERS must be an integer from 1 to 8.");
}
console.info(`Collecting Twitch channels with ${profileWorkers} parallel profile batches.`);
await Promise.all([run(scanPage), ...Array.from({ length: profileWorkers }, () => run(profileBatch))]);
process.exit(0);
