import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Bun's script runner does not always pass --env-file through to a nested
// `bun server.ts`, so load the file explicitly before importing the server.
const envPath = resolve(import.meta.dir, ".env");
if (!existsSync(envPath)) {
  console.error("Missing .env. Copy .env.example to .env and fill in the Twitch credentials.");
  process.exit(1);
}

for (const line of (await Bun.file(envPath).text()).split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!match) continue;
  const [, key, raw] = match;
  const value = raw.replace(/^(['"])(.*)\1$/, "$2");
  process.env[key] = value;
}

// Static imports run before this file's body, so the server must be imported
// only after .env has been applied; the literal specifier is intentional.
await import("./server.ts");
