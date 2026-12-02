import { createHmac, randomBytes } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { getDb, type Db } from "../../db/src/index";

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
export const passwordSchema = z
  .string()
  .min(12, "Au moins 12 caractères.")
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= 72,
    "72 octets maximum (limite bcrypt).",
  );
export type LoginResult =
  | { ok: true; token: string }
  | { ok: false; reason: "INVALID" | "LOCKED" | "UNCONFIGURED" };
export function hashSession(token: string) {
  const secret = process.env.DASHBOARD_SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error(
      "DASHBOARD_SESSION_SECRET doit contenir au moins 32 caractères.",
    );
  return createHmac("sha256", secret).update(token).digest("hex");
}
export async function login(
  password: string,
  db: Db = getDb(),
  now = new Date(),
): Promise<LoginResult> {
  if (Buffer.byteLength(password) > 72 || !password)
    return { ok: false, reason: "INVALID" };
  // Un verrou unique en base résiste aux requêtes parallèles et aux redémarrages.
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73499001)`;
      const setting = await tx.setting.findUnique({
        where: { key: "passwordHash" },
      });
      if (!setting || typeof setting.value !== "string")
        return { ok: false, reason: "UNCONFIGURED" };
      const guard = await tx.loginGuard.upsert({
        where: { id: "owner" },
        create: { id: "owner" },
        update: {},
      });
      if (guard.lockedUntil && guard.lockedUntil > now)
        return { ok: false, reason: "LOCKED" };
      if (!(await compare(password, setting.value))) {
        const failures = guard.lockedUntil ? 1 : guard.failures + 1;
        await tx.loginGuard.update({
          where: { id: "owner" },
          data: {
            failures,
            lockedUntil:
              failures >= 5 ? new Date(now.getTime() + 15 * 60_000) : null,
          },
        });
        return { ok: false, reason: failures >= 5 ? "LOCKED" : "INVALID" };
      }
      const token = randomBytes(32).toString("base64url");
      await tx.session.create({
        data: {
          tokenHash: hashSession(token),
          expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000),
        },
      });
      await tx.loginGuard.update({
        where: { id: "owner" },
        data: { failures: 0, lockedUntil: null },
      });
      return { ok: true, token };
    },
    { timeout: 20_000 },
  );
}
export async function getSession(
  token: string | undefined,
  db: Db = getDb(),
  now = new Date(),
) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashSession(token) },
  });
  return session && session.expiresAt > now
    ? { id: session.id, expiresAt: session.expiresAt }
    : null;
}
export async function logout(token: string | undefined, db: Db = getDb()) {
  if (token)
    await db.session.deleteMany({ where: { tokenHash: hashSession(token) } });
}
export async function setPassword(password: string, db: Db = getDb()) {
  const value = await hash(passwordSchema.parse(password), 12);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(73499001)`;
    await tx.setting.upsert({
      where: { key: "passwordHash" },
      create: { key: "passwordHash", value },
      update: { value },
    });
    await tx.session.deleteMany();
    await tx.loginGuard.upsert({
      where: { id: "owner" },
      create: { id: "owner" },
      update: { failures: 0, lockedUntil: null },
    });
  });
}
