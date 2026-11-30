// Streamers the user has opened (a Twitch or Telegram link clicked), kept in Postgres.
import { mkdir } from "node:fs/promises";
import postgres from "postgres";
import { HttpError } from "./route";

type Query = (text: string, params?: string[]) => Promise<Record<string, string>[]>;

const SCHEMA = `
  create table if not exists opened_streamers (
    streamer_id text primary key,
    login text not null,
    name text not null,
    first_opened_at timestamptz not null default now(),
    last_opened_at timestamptz not null default now(),
    open_count integer not null default 1,
    last_via text not null
  )
`;

// DATABASE_URL (or POSTGRES_URL) points at a Postgres server. Without it the history lives in an embedded
// Postgres (PGlite) under .data/, which needs a writable disk, so it suits local use but not Vercel.
async function open(): Promise<Query> {
  // The Neon integration on Vercel sets both names.
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (url) {
    // Pooled (pgbouncer) endpoints do not support prepared statements.
    const sql = postgres(url, { max: 1, prepare: false });
    return async (text, params) => [...(await sql.unsafe<Record<string, string>[]>(text, params))];
  }
  if (process.env.VERCEL) {
    // 503 tells the dashboard to keep the history in the browser instead.
    throw new HttpError(503, "No database is connected, so the history is kept in this browser. Add Neon under the Vercel project's Storage tab to share it across devices.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  await mkdir(".data", { recursive: true });
  const db = new PGlite(".data/pglite");
  return async (text, params) => (await db.query<Record<string, string>>(text, params)).rows;
}

let ready: Promise<Query> | undefined;

function connection(): Promise<Query> {
  ready ??= open()
    .then(async (query) => {
      await query(SCHEMA);
      return query;
    })
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

const respond = (work: () => Promise<Response>) =>
  work().catch((error: unknown) => {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Could not reach the history database." }, { status: 502 });
  });

export const list = () =>
  respond(async () => {
    const query = await connection();
    const rows = await query("select streamer_id from opened_streamers");
    return Response.json({ ids: rows.map((r) => r.streamer_id) });
  });

export const record = (request: Request) =>
  respond(async () => {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const text = (value: unknown, max: number) => (typeof value === "string" && value.length > 0 && value.length <= max ? value : null);
    const id = text(body?.id, 64);
    const login = text(body?.login, 64);
    const name = text(body?.name, 128);
    const via = body?.via === "twitch" || body?.via === "telegram" ? body.via : null;
    if (!id || !login || !name || !via) throw new HttpError(400, "Expected id, login, name and via (twitch or telegram).");
    const query = await connection();
    await query(
      `insert into opened_streamers (streamer_id, login, name, last_via)
       values ($1, $2, $3, $4)
       on conflict (streamer_id) do update set
         login = excluded.login,
         name = excluded.name,
         last_opened_at = now(),
         open_count = opened_streamers.open_count + 1,
         last_via = excluded.last_via`,
      [id, login, name, via],
    );
    return Response.json({ ok: true });
  });

export const remove = (request: Request) =>
  respond(async () => {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id || id.length > 64) throw new HttpError(400, "Expected the id of the streamer to unmark.");
    const query = await connection();
    await query("delete from opened_streamers where streamer_id = $1", [id]);
    return Response.json({ ok: true });
  });
