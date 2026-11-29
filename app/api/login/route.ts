import { checkCredentials, createSession, SESSION_SECONDS, sessionCookie } from "@/lib/auth";

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!(await checkCredentials(username, password))) {
    return Response.json({ error: "Wrong username or password." }, { status: 401 });
  }
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(await createSession(), SESSION_SECONDS) } });
}
