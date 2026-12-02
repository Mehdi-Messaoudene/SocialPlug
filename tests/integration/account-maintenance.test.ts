import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDb } from "../../packages/db/src/index";
import { credentials, storeAccount } from "../../packages/core/src/accounts";
import { maintainAccountConnections } from "../../packages/core/src/account-maintenance";

const db = getDb();
const profile = "fixture-account-maintenance";
const marker = "accounts:last-expiry-check";
const dayMs = 86_400_000;
const expiry = (days: number) => new Date(Date.now() + days * dayMs);
async function account(
  platform: "INSTAGRAM" | "YOUTUBE" | "THREADS" | "BLUESKY" = "INSTAGRAM",
  days = 5,
  refresh?: string,
) {
  const row = await storeAccount(
    platform,
    profile,
    `fixture-maintenance-${platform}`,
    "fleetoradz",
    "fixture-access",
    refresh,
  );
  return db.account.update({
    where: { id: row.id },
    data: { tokenExpiresAt: expiry(days) },
  });
}
async function nextRun() {
  await db.setting.update({
    where: { key: marker },
    data: { value: expiry(-2).toISOString() },
  });
}
beforeEach(async () => {
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.notification.deleteMany({ where: { kind: "account_expiring" } });
  await db.setting.deleteMany({ where: { key: marker } });
  await db.profile.upsert({
    where: { id: profile },
    create: { id: profile, name: "Recette expiration" },
    update: {},
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected provider call");
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.profile.deleteMany({ where: { id: profile } });
  await db.setting.deleteMany({ where: { key: marker } });
  await db.notification.deleteMany({ where: { kind: "account_expiring" } });
  await db.$disconnect();
});

it("notifie Meta une fois par compte et date, même après lecture, redémarrage ou appels concurrents", async () => {
  const a = await account();
  await Promise.all([
    maintainAccountConnections(),
    maintainAccountConnections(),
  ]);
  const notice = await db.notification.findFirstOrThrow({
    where: { kind: "account_expiring" },
  });
  expect(notice.message).toBe(
    `Le compte Instagram fleetoradz expire le ${a.tokenExpiresAt!.toLocaleDateString("fr-FR", { timeZone: "Africa/Algiers" })} : cliquer sur Reconnecter dans Comptes sociaux.`,
  );
  await db.notification.update({
    where: { id: notice.id },
    data: { readAt: new Date() },
  });
  await nextRun();
  await Promise.all([
    maintainAccountConnections(),
    maintainAccountConnections(),
  ]);
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(1);
  expect(
    (await db.notification.findUniqueOrThrow({ where: { id: notice.id } }))
      .readAt,
  ).not.toBeNull();
  expect(
    (await db.account.findUniqueOrThrow({ where: { id: a.id } })).status,
  ).toBe("CONNECTED");
  await db.account.update({
    where: { id: a.id },
    data: { tokenExpiresAt: expiry(6) },
  });
  await nextRun();
  await maintainAccountConnections();
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("ignore les comptes sans date, lointains ou déconnectés et conserve le marqueur quotidien", async () => {
  const a = await account("INSTAGRAM", 8);
  await maintainAccountConnections();
  await db.account.update({
    where: { id: a.id },
    data: { tokenExpiresAt: expiry(1) },
  });
  await maintainAccountConnections();
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(0);
  await nextRun();
  await db.account.update({
    where: { id: a.id },
    data: { status: "DISCONNECTED" },
  });
  await maintainAccountConnections();
  await nextRun();
  await db.account.update({
    where: { id: a.id },
    data: { status: "CONNECTED", tokenExpiresAt: null },
  });
  await maintainAccountConnections();
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

it("notifie aussi un compte déjà expiré sans jeton renouvelable", async () => {
  await account("INSTAGRAM", -1);
  await maintainAccountConnections();
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("renouvelle YouTube avant sept jours avec rotation et chiffrement sans notification", async () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "fixture-google");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture-secret");
  const a = await account("YOUTUBE", 7, "fixture-refresh");
  const transport = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        access_token: "fixture-new-access",
        refresh_token: "fixture-new-refresh",
        expires_in: 30 * 86400,
      }),
    );
  vi.stubGlobal("fetch", transport);
  await Promise.all([
    maintainAccountConnections(),
    maintainAccountConnections(),
  ]);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport.mock.calls[0]![0]).toBe(
    "https://oauth2.googleapis.com/token",
  );
  expect(
    new URLSearchParams(transport.mock.calls[0]![1].body).get("refresh_token"),
  ).toBe("fixture-refresh");
  const stored = await db.account.findUniqueOrThrow({ where: { id: a.id } });
  expect(stored.tokenExpiresAt!.getTime()).toBeGreaterThan(
    expiry(29).getTime(),
  );
  expect(stored.tokenEnc).not.toContain("fixture-new-access");
  expect((await credentials(a.id)).credentials).toMatchObject({
    token: "fixture-new-access",
    refreshToken: "fixture-new-refresh",
  });
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(0);
});

it.each(["THREADS", "BLUESKY"] as const)(
  "réutilise le renouvellement %s et conserve les jetons de renouvellement",
  async (platform) => {
    const a = await account(
      platform,
      1,
      platform === "BLUESKY" ? "fixture-refresh" : undefined,
    );
    const transport = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          platform === "BLUESKY"
            ? {
                accessJwt: "fixture-rotated",
                refreshJwt: "fixture-rotated-refresh",
              }
            : { access_token: "fixture-rotated", expires_in: 60 * 86400 },
        ),
      );
    vi.stubGlobal("fetch", transport);
    await maintainAccountConnections();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]![0])).toContain(
      platform === "THREADS" ? "th_refresh_token" : "refreshSession",
    );
    expect((await credentials(a.id)).credentials.token).toBe("fixture-rotated");
    expect(
      await db.notification.count({ where: { kind: "account_expiring" } }),
    ).toBe(0);
  },
);

it("isole les échecs HTTP, prévient sans secret et retente au prochain jour", async () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "fixture-google");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture-secret");
  await account("YOUTUBE", 2, "fixture-refresh");
  await account("INSTAGRAM", 2);
  const transport = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(
        Response.json({ error: "fixture-sensitive-error" }, { status: 400 }),
      ),
    );
  vi.stubGlobal("fetch", transport);
  await maintainAccountConnections();
  await maintainAccountConnections();
  expect(transport).toHaveBeenCalledTimes(1);
  await nextRun();
  await maintainAccountConnections();
  expect(transport).toHaveBeenCalledTimes(2);
  const notices = await db.notification.findMany({
    where: { kind: "account_expiring" },
  });
  expect(notices).toHaveLength(2);
  expect(JSON.stringify(notices)).not.toMatch(
    /fixture-sensitive|fixture-refresh|fixture-access|fixture-secret/,
  );
});

it("ne notifie pas une expiration remplacée par une reconnexion pendant l'appel HTTP", async () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "fixture-google");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture-secret");
  const a = await account("YOUTUBE", 2, "fixture-refresh");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      await db.account.update({
        where: { id: a.id },
        data: { tokenExpiresAt: expiry(30) },
      });
      return Response.json({ error: "fixture-failure" }, { status: 400 });
    }),
  );
  await maintainAccountConnections();
  expect(
    await db.notification.count({ where: { kind: "account_expiring" } }),
  ).toBe(0);
});
