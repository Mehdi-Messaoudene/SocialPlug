import { beforeEach, afterAll, describe, expect, it } from "vitest";
import { getDb } from "../../packages/db/src/index";
import {
  login,
  logout,
  getSession,
  hashSession,
  setPassword,
  passwordSchema,
} from "../../packages/core/src/auth";
import { settingsSchema } from "../../packages/core/src/settings";
const db = getDb();
const password = "SocialPlug-Test-Only-2026";
beforeEach(async () => {
  await setPassword(password, db);
});
afterAll(async () => {
  await db.$disconnect();
});
describe("authentification PostgreSQL réelle", () => {
  it("stocke un hash bcrypt et une empreinte de session, jamais les secrets bruts", async () => {
    const setting = await db.setting.findUniqueOrThrow({
      where: { key: "passwordHash" },
    });
    expect(setting.value).toMatch(/^\$2[ab]\$12\$/);
    const result = await login(password, db);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Échec connexion");
    const session = await db.session.findUniqueOrThrow({
      where: { tokenHash: hashSession(result.token) },
    });
    expect(session.tokenHash).not.toBe(result.token);
    expect(await getSession(result.token, db)).not.toBeNull();
    expect(await getSession(result.token + "x", db)).toBeNull();
    expect(
      await getSession(result.token, db, new Date(Date.now() + 31 * 86400_000)),
    ).toBeNull();
    await logout(result.token, db);
    expect(await getSession(result.token, db)).toBeNull();
  });
  it("verrouille cinq tentatives parallèles et persiste le verrou en base", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => login("wrong-password", db)),
    );
    expect(results.filter((r) => !r.ok && r.reason === "LOCKED")).toHaveLength(
      1,
    );
    expect(
      (await db.loginGuard.findUniqueOrThrow({ where: { id: "owner" } }))
        .failures,
    ).toBe(5);
    expect(await login(password, db)).toEqual({ ok: false, reason: "LOCKED" });
    const later = new Date(Date.now() + 16 * 60_000);
    const unlocked = await login(password, db, later);
    expect(unlocked.ok).toBe(true);
  });
  it("repart à un échec après expiration du verrou", async () => {
    await db.loginGuard.update({
      where: { id: "owner" },
      data: { failures: 5, lockedUntil: new Date(Date.now() - 1) },
    });
    expect(await login("wrong-password", db)).toEqual({
      ok: false,
      reason: "INVALID",
    });
    expect(
      (await db.loginGuard.findUniqueOrThrow({ where: { id: "owner" } }))
        .failures,
    ).toBe(1);
  });
  it("révoque les sessions au changement de mot de passe", async () => {
    const result = await login(password, db);
    if (!result.ok) throw new Error("Échec connexion");
    await setPassword("Changed-Test-Password-2026", db);
    expect(await getSession(result.token, db)).toBeNull();
    expect((await login(password, db)).ok).toBe(false);
    expect((await login("Changed-Test-Password-2026", db)).ok).toBe(true);
  });
  it("valide longueur bcrypt et fuseaux IANA", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("é".repeat(37)).success).toBe(false);
    expect(
      settingsSchema.safeParse({ name: "Moi", timezone: "Africa/Algiers" })
        .success,
    ).toBe(true);
    expect(
      settingsSchema.safeParse({ name: "", timezone: "Mars/Nope" }).success,
    ).toBe(false);
  });
  it("initialise neuf réseaux sans activer de polling et protège les tables cloud", async () => {
    expect(await db.pollingConfig.count()).toBe(63);
    expect(await db.pollingConfig.count({ where: { enabled: true } })).toBe(0);
    const tables = await db.$queryRaw<
      { tablename: string; rowsecurity: boolean }[]
    >`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    expect(tables.length).toBe(31);
    expect(tables.every((t) => t.rowsecurity)).toBe(true);
  });
});
