import { HttpError, route } from "@/lib/route";

// Only the Selenium sidecar knows which languages it can select; the Helix API has no such list.
export const GET = route(() => {
  throw new HttpError(404, "Unknown API route.");
});
