import { sessionCookie } from "@/lib/auth";

export async function POST(): Promise<Response> {
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie("", 0) } });
}
