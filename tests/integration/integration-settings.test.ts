import { beforeEach, afterEach, afterAll, it, expect, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { getDb } from "../../packages/db/src/index";
import {
  saveIntegrationSettings,
  clearIntegrationSettings,
  getIntegrationValues,
  getIntegrationStatuses,
  integrationSettingKey,
} from "../../packages/core/src/integration-settings";
import {
  integrationDefinitions,
  integrationGroupIds,
} from "../../packages/shared/src/integrations";
import {
  getConnectUrl,
  oauthCallback,
  credentials,
} from "../../packages/core/src/accounts";
import {
  uploadBytes,
  publicMedia,
  deleteMedia,
} from "../../packages/core/src/media";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../../packages/mcp/src/index";
import { toolInputSchema } from "../../packages/core/src/operations";
import { publicView } from "../../packages/core/src/domain";
const db = getDb();
const prefix = "integration:";
const profile = "fixture-integrations";
const meta = {
  META_APP_ID: "fixture-meta-client",
  META_APP_SECRET: "fixture-meta-secret",
};
const saveMeta = () => saveIntegrationSettings({ group: "meta", fields: meta });
beforeEach(async () => {
  await db.setting.deleteMany({ where: { key: { startsWith: prefix } } });
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.oAuthState.deleteMany({ where: { profileId: profile } });
  await db.profile.upsert({
    where: { id: profile },
    create: { id: profile, name: "Configuration de recette" },
    update: {},
  });
  for (const group of integrationGroupIds)
    for (const field of integrationDefinitions[group].fields)
      vi.stubEnv(field.key, "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.setting.deleteMany({ where: { key: { startsWith: prefix } } });
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.oAuthState.deleteMany({ where: { profileId: profile } });
  await db.profile.deleteMany({ where: { id: profile } });
  await db.$disconnect();
});
it("chiffre la configuration entière et ne renvoie jamais le secret au navigateur", async () => {
  const result = await saveMeta();
  const row = await db.setting.findUniqueOrThrow({
    where: { key: integrationSettingKey("meta") },
  });
  expect(JSON.stringify(row.value)).not.toContain(meta.META_APP_SECRET);
  expect(JSON.stringify(row.value)).not.toContain(meta.META_APP_ID);
  expect(JSON.stringify(result)).not.toContain(meta.META_APP_SECRET);
  expect(result.find((s) => s.id === "meta")).toMatchObject({
    ready: true,
    source: "database",
    fields: {
      META_APP_ID: { value: meta.META_APP_ID },
      META_APP_SECRET: { configured: true },
    },
  });
  expect(
    result.find((s) => s.id === "meta")!.fields.META_APP_SECRET,
  ).not.toHaveProperty("value");
  expect(publicView({ valueEnc: "enveloppe", id: "visible" })).toEqual({
    id: "visible",
  });
});
it("utilise immédiatement les identifiants saisis sans environnement ni appel réseau", async () => {
  vi.stubGlobal("fetch", vi.fn());
  await saveMeta();
  const link = new URL((await getConnectUrl("FACEBOOK", profile)).url);
  expect(link.searchParams.get("client_id")).toBe(meta.META_APP_ID);
  expect(link.toString()).not.toContain(meta.META_APP_SECRET);
  expect(fetch).not.toHaveBeenCalled();
});
it("conserve un secret laissé vide et remplace une valeur explicitement ressaisie", async () => {
  await saveMeta();
  await saveIntegrationSettings({
    group: "meta",
    fields: { META_APP_ID: "updated-client", META_APP_SECRET: "" },
  });
  expect(await getIntegrationValues("meta")).toMatchObject({
    META_APP_ID: "updated-client",
    META_APP_SECRET: meta.META_APP_SECRET,
  });
  await saveIntegrationSettings({
    group: "meta",
    fields: { META_APP_SECRET: "replacement-secret" },
  });
  expect((await getIntegrationValues("meta")).META_APP_SECRET).toBe(
    "replacement-secret",
  );
});
it("raccorde Meta avec les permissions de publication par défaut et distingue les réseaux", async () => {
  await saveMeta();
  vi.stubGlobal("fetch", vi.fn());
  const instagram = new URL((await getConnectUrl("INSTAGRAM", profile)).url);
  const facebook = new URL((await getConnectUrl("FACEBOOK", profile)).url);
  expect(instagram.searchParams.get("scope")?.split(",")).toEqual([
    "pages_show_list",
    "pages_read_engagement",
    "business_management",
    "instagram_basic",
    "instagram_content_publish",
    "instagram_manage_comments",
    "instagram_manage_messages",
  ]);
  expect(facebook.searchParams.get("scope")?.split(",")).toEqual([
    "pages_show_list",
    "pages_read_engagement",
    "business_management",
    "pages_manage_posts",
  ]);
  expect(instagram.searchParams.get("redirect_uri")).toContain(
    "/oauth/callback/instagram",
  );
  expect(facebook.searchParams.get("redirect_uri")).toContain(
    "/oauth/callback/facebook",
  );
  expect(instagram.toString()).not.toContain(meta.META_APP_SECRET);
  expect(fetch).not.toHaveBeenCalled();
});
it.each(["basic", "publish", "full"] as const)(
  "conserve les scopes exacts Meta pour le niveau %s",
  async (level) => {
    await saveMeta();
    const common = [
      "pages_show_list",
      "pages_read_engagement",
      "business_management",
    ];
    const instagram = new URL(
      (await getConnectUrl("INSTAGRAM", profile, level)).url,
    );
    const facebook = new URL(
      (await getConnectUrl("FACEBOOK", profile, level)).url,
    );
    expect(instagram.searchParams.get("scope")!.split(",")).toEqual([
      ...common,
      "instagram_basic",
      ...(level === "basic"
        ? []
        : [
            "instagram_content_publish",
            "instagram_manage_comments",
            "instagram_manage_messages",
          ]),
    ]);
    expect(facebook.searchParams.get("scope")!.split(",")).toEqual([
      ...common,
      ...(level === "basic" ? [] : ["pages_manage_posts"]),
      ...(level === "full"
        ? ["pages_messaging", "ads_read", "ads_management"]
        : []),
    ]);
    await expect(
      getConnectUrl("INSTAGRAM", profile, "unknown"),
    ).rejects.toThrow();
  },
);
it.each(["YOUTUBE", "LINKEDIN", "THREADS", "TIKTOK"] as const)(
  "ignore le niveau pour %s",
  async (platform) => {
    for (const group of ["youtube", "linkedin", "threads", "tiktok"] as const) {
      for (const field of integrationDefinitions[group].fields)
        vi.stubEnv(field.key, "fixture-client");
    }
    vi.stubEnv("RELAY_URL", "https://fixture-relay.example");
    const scopes = [];
    for (const level of [undefined, "basic", "publish", "full"]) {
      scopes.push(
        new URL(
          (await getConnectUrl(platform, profile, level)).url,
        ).searchParams.get("scope"),
      );
    }
    expect(scopes[0]).toBeTruthy();
    expect(new Set(scopes).size).toBe(1);
  },
);
it("évite la perte d’un champ lors de deux modifications concurrentes", async () => {
  await saveMeta();
  await Promise.all([
    saveIntegrationSettings({
      group: "meta",
      fields: { META_APP_ID: "parallel-client" },
    }),
    saveIntegrationSettings({
      group: "meta",
      fields: { META_APP_SECRET: "parallel-secret" },
    }),
  ]);
  expect(await getIntegrationValues("meta")).toEqual({
    META_APP_ID: "parallel-client",
    META_APP_SECRET: "parallel-secret",
  });
});
it("reprend une ancienne configuration et la conserve chiffrée sans modifier .env", async () => {
  const hash = async () =>
    createHash("sha256")
      .update(await readFile(".env"))
      .digest("hex");
  const before = await hash();
  vi.stubEnv("META_APP_ID", "legacy-client");
  vi.stubEnv("META_APP_SECRET", "legacy-secret");
  expect(
    (await getIntegrationStatuses()).find((s) => s.id === "meta"),
  ).toMatchObject({ source: "environment", ready: true });
  await saveIntegrationSettings({
    group: "meta",
    fields: { META_APP_ID: "managed-client", META_APP_SECRET: "" },
  });
  vi.stubEnv("META_APP_SECRET", "changed-environment");
  expect((await getIntegrationValues("meta")).META_APP_SECRET).toBe(
    "legacy-secret",
  );
  expect(await hash()).toBe(before);
});
it("efface les identifiants et bloque le retour implicite aux anciennes valeurs", async () => {
  vi.stubEnv("META_APP_ID", "legacy-client");
  vi.stubEnv("META_APP_SECRET", "legacy-secret");
  await clearIntegrationSettings("meta");
  expect(await getIntegrationValues("meta")).toEqual({});
  await expect(getConnectUrl("FACEBOOK", profile)).rejects.toMatchObject({
    code: "CONFIGURATION_REQUIRED",
  });
});
it("refuse les champs techniques et les URL non autorisées sans écrire de configuration", async () => {
  await expect(
    saveIntegrationSettings({
      group: "meta",
      fields: { DATABASE_URL: "forbidden" },
    }),
  ).rejects.toMatchObject({ code: "INVALID_CONFIGURATION_FIELD" });
  for (const url of [
    "http://relay.example",
    "https://user:secret@relay.example",
    "https://relay.example/?secret=value",
  ]) {
    await expect(
      saveIntegrationSettings({ group: "relay", fields: { RELAY_URL: url } }),
    ).rejects.toMatchObject({ code: "INVALID_CONFIGURATION_URL" });
  }
  expect(
    await db.setting.count({ where: { key: { startsWith: prefix } } }),
  ).toBe(0);
});
it("lie le chiffrement à l’application et permet de réinitialiser un enregistrement illisible", async () => {
  await saveMeta();
  const row = await db.setting.findUniqueOrThrow({
    where: { key: integrationSettingKey("meta") },
  });
  await db.setting.create({
    data: { key: integrationSettingKey("youtube"), value: row.value! },
  });
  await expect(getIntegrationValues("youtube")).rejects.toMatchObject({
    code: "CONFIGURATION_UNREADABLE",
  });
  const statuses = await getIntegrationStatuses();
  expect(statuses.find((s) => s.id === "youtube")).toMatchObject({
    ready: false,
    error: expect.any(String),
  });
  expect(JSON.stringify(statuses)).not.toContain(meta.META_APP_SECRET);
  await clearIntegrationSettings("youtube");
  expect(
    (await getIntegrationStatuses()).find((s) => s.id === "youtube"),
  ).not.toHaveProperty("error");
});
it("invalide les autorisations en cours quand l’application ou son adresse de retour change", async () => {
  await saveMeta();
  const first = new URL((await getConnectUrl("FACEBOOK", profile)).url);
  await saveIntegrationSettings({
    group: "meta",
    fields: { META_APP_ID: "new-client" },
  });
  await expect(
    oauthCallback("facebook", first.searchParams.get("state")!, "code"),
  ).rejects.toMatchObject({ code: "INVALID_OAUTH_STATE" });
});
it("utilise les identifiants enregistrés pour l’échange OAuth et le renouvellement", async () => {
  await saveIntegrationSettings({
    group: "youtube",
    fields: {
      GOOGLE_CLIENT_ID: "google-client",
      GOOGLE_CLIENT_SECRET: "google-secret",
    },
  });
  const connect = new URL((await getConnectUrl("YOUTUBE", profile)).url);
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        access_token: "access-fixture",
        refresh_token: "refresh-fixture",
        expires_in: 3600,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        items: [
          {
            id: "fixture-integration-channel",
            snippet: { title: "Chaîne de recette" },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ access_token: "refreshed-fixture", expires_in: 3600 }),
    );
  vi.stubGlobal("fetch", transport);
  const [account] = await oauthCallback(
    "youtube",
    connect.searchParams.get("state")!,
    "fixture-code",
  );
  expect(
    new URLSearchParams(transport.mock.calls[0]![1].body).get("client_secret"),
  ).toBe("google-secret");
  await db.account.update({
    where: { id: account!.id },
    data: { tokenExpiresAt: new Date(0) },
  });
  expect((await credentials(account!.id)).credentials.token).toBe(
    "refreshed-fixture",
  );
  expect(
    new URLSearchParams(transport.mock.calls[2]![1].body).get("client_id"),
  ).toBe("google-client");
});
it("construit les retours TikTok et Threads depuis le relais saisi", async () => {
  await saveIntegrationSettings({
    group: "relay",
    fields: { RELAY_URL: "https://fixture-relay.example/" },
  });
  await saveIntegrationSettings({
    group: "tiktok",
    fields: {
      TIKTOK_CLIENT_KEY: "tiktok-client",
      TIKTOK_CLIENT_SECRET: "tiktok-secret",
    },
  });
  const link = new URL((await getConnectUrl("TIKTOK", profile)).url);
  expect(link.searchParams.get("redirect_uri")).toBe(
    "https://fixture-relay.example/oauth/tiktok",
  );
  expect(
    (await getIntegrationStatuses()).find((s) => s.id === "threads")!
      .redirectUrls,
  ).toEqual(["https://fixture-relay.example/oauth/threads"]);
});
it("refuse un succès Meta sans Page accessible ou sans compte Instagram lié", async () => {
  await saveMeta();
  for (const [pages, expected] of [
    [[], "NO_FACEBOOK_PAGES"],
    [
      [
        {
          id: "fixture-page",
          name: "Page",
          access_token: "fixture-page-token",
        },
      ],
      "NO_INSTAGRAM_ACCOUNT",
    ],
  ] as const) {
    const connect = new URL((await getConnectUrl("INSTAGRAM", profile)).url);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: "fixture-short" }))
        .mockResolvedValueOnce(Response.json({ access_token: "fixture-long" }))
        .mockResolvedValueOnce(Response.json({ data: pages })),
    );
    await expect(
      oauthCallback(
        "instagram",
        connect.searchParams.get("state")!,
        "fixture-code",
      ),
    ).rejects.toMatchObject({ code: expected });
    expect(await db.account.count({ where: { profileId: profile } })).toBe(0);
    await expect(
      oauthCallback(
        "instagram",
        connect.searchParams.get("state")!,
        "fixture-code",
      ),
    ).rejects.toMatchObject({ code: "INVALID_OAUTH_STATE" });
  }
});
it("enregistre la Page et le compte Instagram autorisés après un retour Meta valide", async () => {
  await saveMeta();
  const connect = new URL((await getConnectUrl("INSTAGRAM", profile)).url);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ access_token: "fixture-short" }))
      .mockResolvedValueOnce(Response.json({ access_token: "fixture-long" }))
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: "fixture-meta-page",
              name: "Page de recette",
              access_token: "fixture-page-token",
              instagram_business_account: {
                id: "fixture-instagram",
                username: "instagram-recette",
              },
            },
          ],
        }),
      ),
  );
  const accounts = await oauthCallback(
    "instagram",
    connect.searchParams.get("state")!,
    "fixture-code",
  );
  expect(accounts.map((account) => [account.platform, account.status])).toEqual(
    [
      ["FACEBOOK", "CONNECTED"],
      ["INSTAGRAM", "CONNECTED"],
    ],
  );
  expect(JSON.stringify(accounts)).not.toContain("fixture-page-token");
});
it("découvre une Page Facebook sans demander de données ou permission Instagram", async () => {
  await saveMeta();
  const connect = new URL((await getConnectUrl("FACEBOOK", profile)).url);
  const transport = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "fixture-short" }))
    .mockResolvedValueOnce(Response.json({ access_token: "fixture-long" }))
    .mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: "fixture-facebook-only",
            name: "Page de recette",
            access_token: "fixture-page-token",
          },
        ],
      }),
    );
  vi.stubGlobal("fetch", transport);
  const accounts = await oauthCallback(
    "facebook",
    connect.searchParams.get("state")!,
    "fixture-code",
  );
  expect(accounts.map((account) => account.platform)).toEqual(["FACEBOOK"]);
  expect(
    new URL(String(transport.mock.calls[2]![0])).searchParams.get("fields"),
  ).toBe("id,name,access_token");
});
it("signe les médias avec le stockage configuré dans la plateforme", async () => {
  await saveIntegrationSettings({
    group: "storage",
    fields: {
      SUPABASE_URL: "https://fixture.supabase.co",
      SUPABASE_SERVICE_KEY: "fixture-storage-key",
      SUPABASE_MEDIA_BUCKET: "private-media",
    },
  });
  const media = await uploadBytes(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  const transport = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ Key: "fixture-key" }))
    .mockResolvedValueOnce(
      Response.json({
        signedURL: "/object/sign/private-media/fixture?token=signed",
      }),
    )
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", transport);
  try {
    const url = await publicMedia(media.id);
    expect(url).toContain("fixture.supabase.co");
    expect(String(transport.mock.calls[0]![0])).toContain(
      "/object/private-media/",
    );
    expect(new Headers(transport.mock.calls[0]![1].headers).get("apikey")).toBe(
      "fixture-storage-key",
    );
  } finally {
    await deleteMedia(media.id);
  }
});

it("expose et applique publish par défaut au véritable outil MCP get_connect_url", async () => {
  await saveMeta();
  expect(
    toolInputSchema("get_connect_url").parse({ platform: "FACEBOOK" }),
  ).toMatchObject({ accessLevel: "publish" });
  const server = createMcpServer();
  const client = new Client({ name: "fixture-connect-default", version: "1" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === "get_connect_url",
    )!;
    expect(tool.inputSchema.properties?.accessLevel).toMatchObject({
      default: "publish",
      enum: ["basic", "publish", "full"],
    });
    for (const level of [undefined, "basic", "publish", "full"]) {
      const result = await client.callTool({
        name: "get_connect_url",
        arguments: {
          platform: "FACEBOOK",
          profileId: profile,
          ...(level ? { accessLevel: level } : {}),
        },
      });
      expect(result.isError).not.toBe(true);
      const content = result.structuredContent as { result: { url: string } };
      const scopes = new URL(content.result.url).searchParams
        .get("scope")!
        .split(",");
      expect(scopes.includes("pages_manage_posts")).toBe(level !== "basic");
      expect(scopes.includes("ads_management")).toBe(level === "full");
    }
  } finally {
    await client.close();
    await server.close();
  }
});
