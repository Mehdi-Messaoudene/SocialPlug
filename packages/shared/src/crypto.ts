import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";

const envelope = z
  .object({
    v: z.literal(1),
    iv: z.string().regex(/^[a-f0-9]{24}$/),
    tag: z.string().regex(/^[a-f0-9]{32}$/),
    data: z.string().regex(/^(?:[a-f0-9]{2})*$/),
  })
  .strict();
function keyBytes(key: string) {
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw new Error("TOKEN_ENC_KEY doit contenir 32 octets en hexadécimal.");
  return Buffer.from(key, "hex");
}
/** Le contexte lie le jeton à son compte et son usage (access/refresh). */
export function encryptToken(
  value: string,
  key: string,
  context: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(key), iv);
  cipher.setAAD(Buffer.from(`socialplug:v1:${context}`));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    data: data.toString("hex"),
  });
}
export function decryptToken(
  value: string,
  key: string,
  context: string,
): string {
  const parsed = envelope.parse(JSON.parse(value));
  const cipher = createDecipheriv(
    "aes-256-gcm",
    keyBytes(key),
    Buffer.from(parsed.iv, "hex"),
  );
  cipher.setAAD(Buffer.from(`socialplug:v1:${context}`));
  cipher.setAuthTag(Buffer.from(parsed.tag, "hex"));
  return Buffer.concat([
    cipher.update(Buffer.from(parsed.data, "hex")),
    cipher.final(),
  ]).toString("utf8");
}
