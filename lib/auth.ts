// Single-account sign-in. A session is a signed expiry timestamp in a cookie, so no session store is needed.
// Credentials come from APP_USER / APP_PASSWORD; changing either signs everyone out.

const encoder = new TextEncoder();

export const SESSION_COOKIE = "session";
export const SESSION_SECONDS = 60 * 60 * 24 * 30;

const credentials = () => ({
  user: process.env.APP_USER ?? "admin",
  password: process.env.APP_PASSWORD ?? "admin@admin",
});

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sign(payload: string): Promise<string> {
  const { user, password } = credentials();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`${user}:${password}:${process.env.SESSION_SECRET ?? ""}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
}

const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

// Both sides are fixed-length hex, so this compares in constant time.
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function checkCredentials(user: string, password: string): Promise<boolean> {
  const expected = credentials();
  const [userOk, passwordOk] = await Promise.all([
    sha256(user).then(async (h) => sameHex(h, await sha256(expected.user))),
    sha256(password).then(async (h) => sameHex(h, await sha256(expected.password))),
  ]);
  return userOk && passwordOk;
}

export async function createSession(): Promise<string> {
  const expires = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
  return `${expires}.${await sign(expires)}`;
}

export async function isValidSession(token: string | null | undefined): Promise<boolean> {
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || !(Number(expires) > Date.now() / 1000)) return false;
  return sameHex(signature, await sign(expires));
}

export function sessionCookie(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
