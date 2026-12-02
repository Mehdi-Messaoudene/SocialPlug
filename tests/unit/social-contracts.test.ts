import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { keywordMatches } from "../../packages/core/src/automations";
import { canSend } from "../../packages/core/src/inbox";
import { zonedDateTimeToUtc } from "../../packages/shared/src/dates";
import { telegramAdapter } from "../../packages/core/src/adapters/telegram";
import { blueskyAdapter } from "../../packages/core/src/adapters/bluesky";
import { tiktokAdapter } from "../../packages/core/src/adapters/video";
import { validSignature } from "../../apps/relay/src/index";
import relay from "../../apps/relay/src/index";
import { publicView } from "../../packages/core/src/domain";
const credentials = {
  token: "fixture-token",
  externalId: "fixture-account",
  meta: { chatId: "-1001" },
};
const input = {
  targetId: "fixture-target",
  text: "Bonjour",
  media: [],
  options: {},
  checkpoint: {},
  saveCheckpoint: async () => {},
};
afterEach(() => vi.unstubAllGlobals());
describe("contrats des règles métier", () => {
  it("respecte les fenêtres de 24h et les templates WhatsApp", () => {
    const old = new Date(Date.now() - 1);
    const future = new Date(Date.now() + 60000);
    expect(canSend("INSTAGRAM", null)).toBe(false);
    expect(canSend("FACEBOOK", old)).toBe(false);
    expect(canSend("INSTAGRAM", future)).toBe(true);
    expect(canSend("WHATSAPP", old)).toBe(false);
    expect(canSend("WHATSAPP", old, { name: "approved_template" })).toBe(true);
    expect(canSend("TELEGRAM", null)).toBe(true);
  });
  it("match les mots entiers et accents sans sous-mots ni regex arbitraire", () => {
    expect(keywordMatches("Je veux le CATALOGUE !", ["catalogue"])).toBe(true);
    expect(keywordMatches("Café", ["cafe"])).toBe(true);
    expect(keywordMatches("pas un chaton", ["chat"])).toBe(false);
    expect(keywordMatches("texte", [".*"])).toBe(false);
  });
  it("convertit le fuseau choisi et refuse une heure inexistante", () => {
    expect(zonedDateTimeToUtc("2026-10-15T18:00", "Africa/Algiers")).toBe(
      "2026-10-15T17:00:00.000Z",
    );
    expect(zonedDateTimeToUtc("2026-07-15T18:00", "Europe/Paris")).toBe(
      "2026-07-15T16:00:00.000Z",
    );
    expect(() =>
      zonedDateTimeToUtc("2026-03-29T02:30", "Europe/Paris"),
    ).toThrow();
  });
  it("retire les enveloppes et checkpoints des réponses utilisateur", () => {
    expect(
      publicView({
        tokenEnc: "secret",
        refreshTokenEnc: "secret",
        options: { _checkpoint: { session: "secret" }, title: "ok" },
      }),
    ).toEqual({ options: { title: "ok" } });
  });
});
describe("contrats API, transport simulé sans connexion sociale", () => {
  it("publie Telegram en JSON et extrait l’identifiant réellement renvoyé", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 123 } }),
      );
    vi.stubGlobal("fetch", fetch);
    expect(await telegramAdapter(credentials).publish(input)).toEqual({
      externalId: "123",
    });
    const [url, options] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.telegram.org/botfixture-token/sendMessage");
    expect(JSON.parse(options.body)).toMatchObject({
      chat_id: "-1001",
      text: "Bonjour",
    });
  });
  it("réutilise une clé de publication Bluesky déterministe", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({
          uri: "at://fixture-account/app.bsky.feed.post/fixture-target",
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await blueskyAdapter(credentials).publish(input);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toMatchObject({
      rkey: "fixture-target",
      collection: "app.bsky.feed.post",
    });
  });
  it("ne marque jamais un envoi TikTok comme publication publique", () => {
    expect(tiktokAdapter(credentials).capabilities.draftOnly).toBe(true);
  });
  it("classe une panne après envoi Telegram comme livraison inconnue", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network error")),
    );
    await expect(
      telegramAdapter(credentials).publish(input),
    ).rejects.toMatchObject({ code: "DELIVERY_UNKNOWN", ambiguous: true });
  });
});
describe("relais signé", () => {
  const env = {
    META_APP_SECRET: "fixture-secret",
    META_VERIFY_TOKEN: "fixture-verify",
    SUPABASE_URL: "https://fixture.supabase.co",
    SUPABASE_SERVICE_KEY: "fixture-service-key",
  };
  it("vérifie la signature sur le corps original et rejette une altération", async () => {
    const body = '{"object":"instagram","entry":[]}';
    const signature =
      "sha256=" +
      createHmac("sha256", env.META_APP_SECRET).update(body).digest("hex");
    expect(await validSignature(body, signature, env.META_APP_SECRET)).toBe(
      true,
    );
    expect(
      await validSignature(body + " ", signature, env.META_APP_SECRET),
    ).toBe(false);
    expect(await validSignature(body, null, env.META_APP_SECRET)).toBe(false);
  });
  it("refuse un webhook non signé et ne contacte pas Supabase", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const r = await relay.fetch(
      new Request("https://relay.example/webhooks/meta", {
        method: "POST",
        body: "{}",
      }),
      env,
    );
    expect(r.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("déduplique les événements via la clé du corps signé", async () => {
    const body = '{"object":"instagram","entry":[]}';
    const signature =
      "sha256=" +
      createHmac("sha256", env.META_APP_SECRET).update(body).digest("hex");
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const r = await relay.fetch(
      new Request("https://relay.example/webhooks/meta", {
        method: "POST",
        body,
        headers: { "x-hub-signature-256": signature },
      }),
      env,
    );
    expect(r.status).toBe(200);
    expect(JSON.parse(fetch.mock.calls[0]![1].body).dedupKey).toMatch(
      /^[a-f0-9]{64}$/,
    );
  });
  it("n’accepte aucune URL de redirection fournie par le navigateur", async () => {
    const r = await relay.fetch(
      new Request(
        "https://relay.example/oauth/tiktok?code=a&state=b&redirect_uri=https://evil.example",
      ),
      env,
    );
    expect(r.headers.get("location")).toBe(
      "http://127.0.0.1:3000/oauth/callback/tiktok?code=a&state=b",
    );
  });
});
