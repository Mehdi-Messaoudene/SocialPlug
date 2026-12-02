import { test, expect } from "@playwright/test";
import { config } from "dotenv";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import { savePost } from "../../packages/core/src/posts";
import { ingestMessage } from "../../packages/core/src/inbox";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
config({ quiet: true });
const url = new URL(process.env.DATABASE_URL!);
if (url.hostname !== "127.0.0.1" || url.port !== "55439")
  throw new Error("Cluster de test requis");
url.pathname = "/socialplug_test";
process.env.DATABASE_URL = url.toString();
const db = getDb();
test.beforeAll(async () => {
  await db.profile.upsert({
    where: { id: "fixture-features" },
    create: { id: "fixture-features", name: "Profil de recette" },
    update: {},
  });
  const account = await storeAccount(
    "TELEGRAM",
    "fixture-features",
    "fixture-e2e-chat",
    "Canal de recette",
    "fixture-token",
    undefined,
    undefined,
    { chatId: "fixture-e2e-chat" },
  );
  for (const name of ["A", "B"])
    await ingestMessage(account.id, {
      externalId: "fixture-in-" + name,
      conversationId: "fixture-thread-" + name,
      senderId: "fixture-person-" + name,
      name: "Contact recette " + name,
      text: "Message du contact " + name,
      sentAt: new Date(),
    });
});
test.afterAll(async () => {
  await db.setting.deleteMany({ where: { key: "integration:meta" } });
  await db.oAuthState.deleteMany({ where: { profileId: "fixture-features" } });
  await db.post.deleteMany({ where: { profileId: "fixture-features" } });
  await db.account.deleteMany({ where: { profileId: "fixture-features" } });
  await db.profile.deleteMany({ where: { id: "fixture-features" } });
  await db.$disconnect();
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("SocialPlug-Test-Only-2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");
});

test("brouillon importé : date proposée préremplie et conservée sans programmation", async ({
  page,
}) => {
  const account = await db.account.findFirstOrThrow({
    where: { profileId: "fixture-features" },
  });
  const post = await savePost({
    profileId: "fixture-features",
    text: "Calendrier importé : texte conservé.",
    accountIds: [account.id],
    timezone: "Africa/Algiers",
    proposedFor: "2026-11-02T19:30:00.000Z",
  });
  await page.goto("/composer?id=" + post.id);
  await expect(page.getByLabel("Programmation", { exact: true })).toHaveValue(
    "2026-11-02T20:30",
  );
  await page
    .getByRole("button", { name: "Enregistrer le brouillon", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await db.post.findUniqueOrThrow({ where: { id: post.id } })).revision,
    )
    .toBe(1);
  const saved = await db.post.findUniqueOrThrow({ where: { id: post.id } });
  expect(saved.status).toBe("DRAFT");
  expect(saved.approvedAt).toBeNull();
  expect(saved.scheduledFor!.toISOString()).toBe("2026-11-02T19:30:00.000Z");
  await page.reload();
  await expect(page.getByLabel("Programmation", { exact: true })).toHaveValue(
    "2026-11-02T20:30",
  );
});
test("identifiants depuis les réglages : secret masqué, persistance, OAuth et effacement", async ({
  page,
  request,
}) => {
  const section = page.locator("#integration-settings");
  const secret = "e2e-application-secret-fixture";
  expect((await request.get("/api/integrations")).status()).toBe(401);
  expect(
    (
      await request.post("/api/integrations", {
        data: { action: "clear", group: "meta" },
      })
    ).status(),
  ).toBe(401);
  await page.goto("/settings#integration-settings");
  await expect(
    section.getByRole("heading", { name: "Identifiants des applications" }),
  ).toBeVisible();
  await section
    .getByLabel("ID de l’application Meta", { exact: true })
    .fill("e2e-meta-application");
  await section
    .getByLabel("Secret de l’application Meta", { exact: true })
    .fill(secret);
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/integrations") && r.request().method() === "POST",
  );
  await section
    .getByRole("button", { name: "Enregistrer les identifiants", exact: true })
    .click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(await response.text()).not.toContain(secret);
  await expect(section.getByRole("status")).toContainText(
    "Identifiants enregistrés",
  );
  await expect(
    section.getByLabel("Secret de l’application Meta", { exact: true }),
  ).toHaveValue("");
  await page.reload();
  await expect(
    section.getByLabel("ID de l’application Meta", { exact: true }),
  ).toHaveValue("e2e-meta-application");
  await expect(
    section.getByLabel("Secret de l’application Meta", { exact: true }),
  ).toHaveValue("");
  await expect(
    section.getByText(
      "Secret enregistré. Saisissez une nouvelle valeur pour le remplacer.",
    ),
  ).toBeVisible();
  expect(await page.content()).not.toContain(secret);
  expect(
    JSON.stringify(
      (
        await db.setting.findUniqueOrThrow({
          where: { key: "integration:meta" },
        })
      ).value,
    ),
  ).not.toContain(secret);
  await section.screenshot({
    path: join(tmpdir(), "socialplug-qa", "integrations-desktop.png"),
  });
  await section
    .getByLabel("ID de l’application Meta", { exact: true })
    .fill("e2e-meta-updated");
  await section
    .getByRole("button", { name: "Enregistrer les identifiants", exact: true })
    .click();
  await expect(section.getByRole("status")).toContainText(
    "Identifiants enregistrés",
  );
  const connect = await page.request.post("/api/operations", {
    headers: { Origin: "http://127.0.0.1:3017" },
    data: {
      operation: "get_connect_url",
      input: { platform: "FACEBOOK", profileId: "fixture-features" },
    },
  });
  expect(connect.ok()).toBe(true);
  expect(
    new URL((await connect.json()).result.url).searchParams.get("client_id"),
  ).toBe("e2e-meta-updated");
  const accounts = page.locator("#accounts");
  await page.route("https://www.facebook.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<p>Autorisation Meta simulée</p>",
    }),
  );
  await accounts
    .getByLabel("Profil du compte")
    .selectOption("fixture-features");
  await expect(accounts.locator("details")).not.toHaveAttribute("open");
  await accounts
    .getByRole("button", { name: "Connecter Instagram", exact: true })
    .click();
  await expect(page).toHaveURL(/^https:\/\/www\.facebook\.com\//);
  expect(new URL(page.url()).searchParams.get("scope")?.split(",")).toEqual([
    "pages_show_list",
    "pages_read_engagement",
    "business_management",
    "instagram_basic",
    "instagram_content_publish",
    "instagram_manage_comments",
    "instagram_manage_messages",
  ]);
  await page.goto("/settings#accounts");
  await accounts
    .getByLabel("Profil du compte")
    .selectOption("fixture-features");
  await accounts.getByText("Options avancées", { exact: true }).click();
  await accounts
    .getByLabel("Accès complet Meta (messages Facebook et publicités)")
    .check();
  await accounts
    .getByRole("button", { name: "Connecter Facebook", exact: true })
    .click();
  await expect(page).toHaveURL(/^https:\/\/www\.facebook\.com\//);
  expect(new URL(page.url()).searchParams.get("scope")?.split(",")).toContain(
    "ads_management",
  );
  await page.goto("/settings#integration-settings");
  const rejected = await page.request.post("/api/integrations", {
    headers: { Origin: "https://another-origin.example" },
    data: { action: "clear", group: "meta" },
  });
  expect(rejected.status()).toBe(400);
  const current = await page.request.get("/api/integrations");
  expect(current.headers()["cache-control"]).toBe("no-store");
  expect(JSON.stringify(await current.json())).not.toContain(secret);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    section.getByLabel("ID de l’application Meta", { exact: true }),
  ).toHaveValue("e2e-meta-updated");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await section.screenshot({
    path: join(tmpdir(), "socialplug-qa", "integrations-mobile.png"),
  });
  await section
    .getByRole("button", { name: "Effacer cette configuration", exact: true })
    .click();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(
    section.getByLabel("ID de l’application Meta", { exact: true }),
  ).toHaveValue("e2e-meta-updated");
  await section
    .getByRole("button", { name: "Effacer cette configuration", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Effacer les identifiants", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    section.getByLabel("ID de l’application Meta", { exact: true }),
  ).toHaveValue("");
  await expect(section.getByText("À compléter", { exact: true })).toBeVisible();
});
test("inbox : sélection rapide, brouillon isolé et réponse confirmée visible", async ({
  page,
}) => {
  await page.goto("/inbox");
  const c = await db.conversation.findFirstOrThrow({
    where: { externalId: "fixture-thread-B" },
  });
  let release!: () => void;
  let started!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  let approvalId = "";
  await page.route("**/api/operations", async (route) => {
    const body = route.request().postDataJSON();
    if (body.operation === "get_conversation" && body.input.id !== c.id) {
      const response = await route.fetch();
      started();
      await hold;
      await route.fulfill({ response });
      return;
    }
    if (body.operation === "send_message") {
      const response = await route.fetch();
      const json = await response.json();
      approvalId = json.result.approvalId;
      await route.fulfill({ response });
      return;
    }
    if (
      body.operation === "confirm_action" &&
      body.input.approvalId === approvalId
    ) {
      // Contrat UI uniquement : aucun transport vers Telegram depuis le serveur de recette.
      await db.message.create({
        data: {
          conversationId: c.id,
          externalId: "fixture-ui-out",
          direction: "OUT",
          text: "Réponse de recette",
          sentAt: new Date(),
          deliveryStatus: "SENT",
          attachments: [],
        },
      });
      await db.conversation.update({
        where: { id: c.id },
        data: { lastMessageAt: new Date() },
      });
      await route.fulfill({
        json: { result: { externalId: "fixture-ui-out" } },
      });
      return;
    }
    await route.continue();
  });
  await page.getByRole("button", { name: /Contact recette A/ }).click();
  await start;
  await page.getByRole("button", { name: /Contact recette B/ }).click();
  await expect(
    page.getByRole("heading", { name: "Contact recette B", exact: true }),
  ).toBeVisible();
  const delayed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/operations") &&
      response.request().postDataJSON()?.operation === "get_conversation" &&
      response.request().postDataJSON()?.input.id !== c.id,
  );
  release();
  await delayed;
  await expect(
    page.getByRole("heading", { name: "Contact recette B", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Votre réponse").fill("Réponse de recette");
  await page
    .getByRole("button", { name: "Vérifier la réponse", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Contact recette B");
  await page
    .getByRole("button", { name: "Confirmer l’action", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByRole("article").getByText("Réponse de recette", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Votre réponse")).toHaveValue("");
  await page.getByLabel("Votre réponse").fill("Réservé à B");
  await page.getByRole("button", { name: /Contact recette A/ }).click();
  await expect(
    page.getByRole("heading", { name: "Contact recette A", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Votre réponse")).toHaveValue("");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: join(tmpdir(), "socialplug-qa", "inbox-review-mobile.png"),
    fullPage: true,
  });
});
test("brouillon → aperçu annulé → programmation confirmée → calendrier", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Composer", exact: true }).click();
  await page
    .getByLabel("Profil", { exact: true })
    .selectOption("fixture-features");
  await page.getByRole("checkbox", { name: /Canal de recette/ }).check();
  await page
    .getByLabel("Texte commun")
    .fill("Publication de recette sans envoi réel");
  await page
    .getByRole("button", { name: "Enregistrer le brouillon", exact: true })
    .click();
  await expect(page).toHaveURL(/composer\?id=/);
  const id = new URL(page.url()).searchParams.get("id")!;
  const date = new Date(Date.now() + 86400_000);
  const local =
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Africa/Algiers",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date) + "T09:00";
  await page.getByLabel("Programmation", { exact: true }).fill(local);
  await page.getByRole("button", { name: "Programmer", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Canal de recette");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  expect((await db.post.findUniqueOrThrow({ where: { id } })).status).toBe(
    "DRAFT",
  );
  await page.getByRole("button", { name: "Programmer", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirmer l’action", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect((await db.post.findUniqueOrThrow({ where: { id } })).status).toBe(
    "SCHEDULED",
  );
  await page.getByRole("link", { name: "Calendrier", exact: true }).click();
  await page.getByRole("tab", { name: "Agenda", exact: true }).click();
  await expect(
    page.getByText("Publication de recette sans envoi réel", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("article").getByText("Programmée", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: join(tmpdir(), "socialplug-qa", "calendar-lots.png"),
    fullPage: true,
  });
});
test("toutes les vues principales rendent sans erreur, puis restent accessibles sur mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [path, title] of [
    ["inbox", "Inbox"],
    ["comments", "Commentaires"],
    ["analytics", "Statistiques"],
    ["automations", "Automatisations"],
    ["ads", "Publicités Meta"],
    ["settings", "Réglages"],
  ]) {
    await page.goto(`/${path}`);
    await expect(
      page.getByRole("heading", { name: title, exact: true, level: 1 }),
    ).toBeVisible();
  }
  await page.goto("/settings");
  await page.getByLabel("Thème du dashboard").selectOption("dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({
    path: join(tmpdir(), "socialplug-qa", "settings-dark-lots.png"),
    fullPage: true,
  });
  await page.getByLabel("Thème du dashboard").selectOption("light");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.goto("/automations");
  await page.getByRole("tab", { name: "Séquences", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Créer une séquence", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: join(tmpdir(), "socialplug-qa", "automations-lots.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/composer");
  await expect(
    page.getByRole("heading", { name: "Composer", exact: true, level: 1 }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: join(tmpdir(), "socialplug-qa", "composer-mobile-lots.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("MCP authentifié : initialisation, outils, prompts et appel réel du service", async ({
  request,
}) => {
  expect(
    (
      await request.post("/api/mcp", {
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "test", version: "1" },
          },
        },
      })
    ).status(),
  ).toBe(401);
  const client = new Client({ name: "socialplug-qa", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL("http://127.0.0.1:3017/api/mcp"),
      {
        requestInit: {
          headers: { Authorization: `Bearer ${process.env.MCP_TOKEN}` },
        },
      },
    ),
  );
  try {
    const listed = await client.listTools();
    expect(listed.tools.length).toBeGreaterThanOrEqual(65);
    expect(listed.tools.some((t) => t.name === "publish_post")).toBe(true);
    expect(
      (await client.listPrompts()).prompts.map((p) => p.name).sort(),
    ).toEqual(["inbox", "publish", "report"]);
    const result = await client.callTool({ name: "whoami", arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(JSON.stringify(result)).toContain("personal");
  } finally {
    await client.close();
  }
});
