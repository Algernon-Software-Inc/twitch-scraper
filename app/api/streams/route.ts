import { route } from "@/lib/route";
import { streams } from "@/lib/twitch";

// A six-language Selenium batch can take ~25s through the sidecar, and a Helix
// page may chain several Twitch calls, so allow more than Vercel's short default.
export const maxDuration = 60;

export const GET = route(streams);
