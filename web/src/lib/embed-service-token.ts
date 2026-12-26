import { createHmac, timingSafeEqual } from "crypto";

type EmbedTokenPayload = {
  app_id: string;
  allowed_origin: string;
  exp: number;
};

function b64urlDecode(input: string): string {
  let b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) {
    b64 += "=";
  }
  return Buffer.from(b64, "base64").toString("utf-8");
}

function normalizeOrigin(raw: string): string {
  const u = new URL(raw);
  return u.origin;
}

function constantTimeEq(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Формат: st1.<payload_b64url>.<sig_hex>
 * signature = HMAC_SHA256(secret, payload_b64url)
 */
export function verifyEmbedServiceToken(
  token: string,
  parentOrigin: string,
  secret: string,
): EmbedTokenPayload {
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "st1") {
    throw new Error("invalid_service_token_format");
  }
  if (!secret.trim()) {
    throw new Error("embed_token_secret_missing");
  }
  const payloadB64 = parts[1];
  const sigHex = parts[2].toLowerCase();
  const expectedSig = createHmac("sha256", secret).update(payloadB64).digest("hex");
  if (!constantTimeEq(sigHex, expectedSig)) {
    throw new Error("invalid_service_token_signature");
  }

  let payload: EmbedTokenPayload;
  try {
    payload = JSON.parse(b64urlDecode(payloadB64)) as EmbedTokenPayload;
  } catch {
    throw new Error("invalid_service_token_payload");
  }
  if (
    !payload ||
    typeof payload.app_id !== "string" ||
    typeof payload.allowed_origin !== "string" ||
    typeof payload.exp !== "number"
  ) {
    throw new Error("invalid_service_token_payload");
  }
  if (payload.app_id.trim().length < 2) {
    throw new Error("invalid_service_token_app");
  }

  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp <= now) {
    throw new Error("service_token_expired");
  }

  const normalizedAllowed = normalizeOrigin(payload.allowed_origin);
  const normalizedParent = normalizeOrigin(parentOrigin);
  if (normalizedAllowed !== normalizedParent) {
    throw new Error("service_token_origin_mismatch");
  }
  return {
    app_id: payload.app_id.trim(),
    allowed_origin: normalizedAllowed,
    exp: payload.exp,
  };
}
