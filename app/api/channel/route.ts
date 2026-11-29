import { directRoute } from "@/lib/route";
import { channel } from "@/lib/twitch";

// A single-channel enrichment lookup for the CRM. Works for offline channels too.
export const maxDuration = 30;

export const GET = directRoute(channel);
