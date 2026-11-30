import { indexChanged, indexConnection, readIndex, requestScope } from "@/lib/channelIndex";
import { OFFLINE_DAYS } from "@/lib/dashboard";
import { directRoute, HttpError } from "@/lib/route";

export const GET = directRoute(async (url) => {
  const connection = indexConnection();
  const headers = { "Cache-Control": "private, no-store" };
  if (!connection) return Response.json({ enabled: false }, { headers });
  const q = url.searchParams;
  const game = q.get("game_id") ?? "";
  const langs = [...new Set((q.get("lang") ?? "").split(",").filter(Boolean))].sort();
  const days = Number(q.get("days") ?? "0");
  if (!/^\d{1,20}$/.test(game) || langs.length > 100 || langs.some((lang) => !/^(unknown|[a-z]{2,3}(?:-[a-z]{2,4})?)$/.test(lang))
    || (days !== 0 && !OFFLINE_DAYS.some((day) => day === days))) throw new HttpError(400, "Invalid index scope.");
  const run = q.get("run");
  const revision = q.get("revision");
  const id = q.get("after_id");
  const viewers = Number(q.get("after_viewers"));
  const bigint = (value: string | null) => value !== null && /^\d{1,19}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807");
  if (q.get("watch") === "1") {
    if (!run || !revision || !bigint(run) || !bigint(revision)) throw new HttpError(400, "Invalid index revision.");
    const query = await connection;
    const key = await requestScope(query, { game, lang: langs.join(","), days });
    return Response.json({ changed: await indexChanged(query, key, run, revision) }, { headers });
  }
  const observed = q.get("observed");
  if (observed !== null) {
    if (!bigint(observed) || (run !== null && !bigint(run))) throw new HttpError(400, "Invalid progress cursor.");
    const query = await connection;
    const page = await readIndex(query, `${game}/${langs.join(",")}/${days}`, undefined, undefined, undefined, { run, cursor: observed });
    return Response.json(page, { headers });
  }
  if (run !== null && (!bigint(run) || !bigint(revision) || !id || id.length > 64 || !q.has("after_viewers")
    || !Number.isInteger(viewers) || viewers < 0 || viewers > 2147483647)) throw new HttpError(400, "Invalid index cursor.");
  const query = await connection;
  const scope = { game, lang: langs.join(","), days };
  const key = run ? `${game}/${scope.lang}/${days}` : await requestScope(query, scope);
  const page = await readIndex(query, key, run ?? undefined, revision ?? undefined, run && id ? { id, viewers } : undefined);
  if (run && !page.run) throw new HttpError(409, "The saved roster is no longer available. Refresh to retry.");
  return Response.json({ ...page, enabled: true }, { headers });
});
