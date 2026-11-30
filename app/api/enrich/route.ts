import { HttpError } from "@/lib/route";
import { enrichRequest } from "@/lib/twitch";

export async function POST(request: Request): Promise<Response> {
  try {
    return await enrichRequest(request);
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Could not reach Twitch. Check your connection and try again." }, { status: 502 });
  }
}
