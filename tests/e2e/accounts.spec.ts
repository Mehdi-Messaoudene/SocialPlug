import { test, expect } from "@playwright/test";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import { tmpdir } from "node:os";
import { join } from "node:path";

const url = new URL(process.env.DATABASE_URL!);
if (url.hostname !== "127.0.0.1" || url.port !== "55439")
  throw new Error("Cluster de test requis");
url.pathname = "/socialplug_test";
process.env.DATABASE_URL = url.toString();
const db = getDb();
const profile = "fixture-one-click";
test.beforeAll(async () => {
  await db.profile.upsert({
    where: { id: profile },
    create: { id: profile, name: "Profil connexion" },
    update: {},
  });
  for (const [platform, days] of [
    ["FACEBOOK", null],
    ["INSTAGRAM", 5],
    ["YOUTUBE", -1],
    ["LINKEDIN", 8],
  ] as const) {
    const a = await storeAccount(
      platform,
      profile,
      `fixture-one-click-${platform}`,
      `Recette ${platform}`,
      "fixture-token",
    );
    await db.account.update({
      where: { id: a.id },
      data: {
        tokenExpiresAt:
          days === null ? null : new Date(Date.now() + days * 86_400_000),
      },
    });
  }
});
test.afterAll(async () => {
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.profile.deleteMany({ where: { id: profile } });
  await db.$disconnect();
});
test.beforeEach(async ({ page }) => {
  // No navigation ever reaches an external provider.
  await page.route(
    /^https?:\/\/(?!127\.0\.0\.1(?::|\/)|localhost(?::|\/))/,
    (route) => route.abort(),
  );
  await page.goto("/login");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("SocialPlug-Test-Only-2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/settings#accounts");
});

test("six connexions en un clic, options Meta, badges et formulaires à 390 px", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const panel = page.locator("#accounts");
  await expect(page).toHaveTitle(/SocialPlug/);
  await expect(
    panel.getByRole("heading", { name: "Comptes sociaux", exact: true }),
  ).toBeVisible();
  await expect(panel.locator("details")).not.toHaveAttribute("open");
  await panel.getByLabel("Profil du compte").selectOption(profile);
  const networks = [
    "Facebook",
    "Instagram",
    "YouTube",
    "LinkedIn",
    "Threads",
    "TikTok",
  ];
  for (const name of networks) {
    await expect(
      panel.getByRole("button", {
        name: `${["Threads", "TikTok"].includes(name) ? "Connecter" : "Reconnecter"} ${name}`,
        exact: true,
      }),
    ).toBeVisible();
  }
  for (const [platform, label] of [
    ["FACEBOOK", "Actif"],
    ["INSTAGRAM", "Expire bientôt"],
    ["YOUTUBE", "Expiré"],
    ["LINKEDIN", "Actif"],
  ]) {
    await expect(
      panel
        .locator("article")
        .filter({ hasText: `Recette ${platform}` })
        .locator('[data-slot="badge"]'),
    ).toHaveText(label!);
  }
  await panel.screenshot({
    path: join(tmpdir(), "socialplug-qa", "accounts-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByText("Options avancées", { exact: true }).click();
  const advanced = panel.getByLabel(
    "Accès complet Meta (messages Facebook et publicités)",
  );
  await expect(advanced).not.toBeChecked();
  await advanced.check();
  await panel.getByLabel("Réseau à connecter").selectOption("BLUESKY");
  await expect(panel.getByLabel("Identifiant Bluesky")).toBeVisible();
  await expect(
    panel.getByLabel("Mot de passe d’application Bluesky"),
  ).toHaveAttribute("type", "password");
  await panel.getByLabel("Réseau à connecter").selectOption("WHATSAPP");
  await expect(
    panel.getByLabel("Identifiant du compte WhatsApp Business"),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await panel.screenshot({
    path: join(tmpdir(), "socialplug-qa", "accounts-mobile.png"),
  });
  expect(errors).toEqual([]);
  await advanced.uncheck();

  const calls: Record<string, string>[] = [];
  await page.route("**/api/operations", async (route) => {
    const body = route.request().postDataJSON();
    if (body.operation !== "get_connect_url") return route.continue();
    calls.push(body.input);
    await route.fulfill({
      json: {
        result: {
          url: `http://127.0.0.1:3017/settings?fixture=${body.input.platform}`,
        },
      },
    });
  });
  for (const [index, name] of networks.entries()) {
    await page.goto("/settings#accounts");
    await panel.getByLabel("Profil du compte").selectOption(profile);
    if (index === 1 || index === 2) {
      await panel.getByText("Options avancées", { exact: true }).click();
      await advanced.check();
    }
    await panel
      .getByRole("button", {
        name: `${index < 4 ? "Reconnecter" : "Connecter"} ${name}`,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(new RegExp(`fixture=${name.toUpperCase()}$`));
    expect(calls.at(-1)).toEqual({
      platform: name.toUpperCase(),
      profileId: profile,
      accessLevel: index === 1 ? "full" : "publish",
    });
  }
  // The row reconnects its own profile even if a different profile is selected above.
  await page.goto("/settings#accounts");
  await panel
    .locator("article")
    .filter({ hasText: "Recette INSTAGRAM" })
    .getByRole("button", { name: "Reconnecter", exact: true })
    .click();
  await expect(page).toHaveURL(/fixture=INSTAGRAM$/);
  expect(calls.at(-1)).toEqual({
    platform: "INSTAGRAM",
    profileId: profile,
    accessLevel: "publish",
  });
});
