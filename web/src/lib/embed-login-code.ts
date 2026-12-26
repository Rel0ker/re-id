import { randomBytes } from "crypto";

type Entry = {
  sessionToken: string;
  appId: string;
  parentOrigin: string;
  expiresAt: number;
};

const TTL_SECONDS = 60;
const store = new Map<string, Entry>();

function nowMs() {
  return Date.now();
}

function cleanup() {
  const now = nowMs();
  for (const [k, v] of store.entries()) {
    if (v.expiresAt <= now) {
      store.delete(k);
    }
  }
}

export function issueEmbedLoginCode(
  sessionToken: string,
  appId: string,
  parentOrigin: string,
): { code: string; expiresInSeconds: number } {
  cleanup();
  const code = randomBytes(24).toString("base64url");
  store.set(code, {
    sessionToken,
    appId,
    parentOrigin,
    expiresAt: nowMs() + TTL_SECONDS * 1000,
  });
  return { code, expiresInSeconds: TTL_SECONDS };
}

export function consumeEmbedLoginCode(
  code: string,
  appId: string,
  parentOrigin: string,
): string | null {
  cleanup();
  const entry = store.get(code);
  if (!entry) return null;
  store.delete(code);
  if (entry.expiresAt <= nowMs()) return null;
  if (entry.appId !== appId) return null;
  if (entry.parentOrigin !== parentOrigin) return null;
  return entry.sessionToken;
}
