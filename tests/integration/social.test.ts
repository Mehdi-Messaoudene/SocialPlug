import {
  beforeEach,
  afterEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import {
  runTool,
  previewAction,
  confirmAction,
} from "../../packages/core/src/operations";
import {
  getPost,
  publishTarget,
  savePost,
  schedulePost,
} from "../../packages/core/src/posts";
import { ingestMessage } from "../../packages/core/src/inbox";
import {
  previewAudience,
  runSequences,
  runCommentAutomations,
  runWelcomeRules,
  runBroadcasts,
} from "../../packages/core/src/automations";
import { getConnectUrl, oauthCallback } from "../../packages/core/src/accounts";
import { analyticsSummary } from "../../packages/core/src/analytics";
const db = getDb();
let accountId: string;
beforeEach(async () => {
  vi.unstubAllGlobals();
  await db.actionApproval.deleteMany();
  await db.post.deleteMany({ where: { profileId: "fixture-lots" } });
  await db.account.deleteMany({ where: { profileId: "fixture-lots" } });
  await db.profile.upsert({
    where: { id: "fixture-lots" },
    create: { id: "fixture-lots", name: "Tests lots" },
    update: {},
  });
  const a = await storeAccount(
    "TELEGRAM",
    "fixture-lots",
    "fixture-chat",
    "Canal fixture",
    "fixture-token",
    undefined,
    undefined,
    { chatId: "fixture-chat" },
  );
  accountId = a.id;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.post.deleteMany({ where: { profileId: "fixture-lots" } });
  await db.account.deleteMany({ where: { profileId: "fixture-lots" } });
  await db.profile.deleteMany({ where: { id: "fixture-lots" } });
  await db.$disconnect();
});
const draft = () =>
  savePost({
    profileId: "fixture-lots",
    text: "Publication de recette",
    accountIds: [accountId],
  });
describe("publications durables et confirmations sur Postgres", () => {
  it("enregistre un brouillon sans créer d’envoi ni appeler de fournisseur", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const p = await draft();
    expect(p.status).toBe("DRAFT");
    expect((await getPost(p.id)).targets).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("n’envoie qu’après confirmation et refuse une seconde consommation", async () => {
    const p = await draft();
    const approval = await previewAction("publish_post", {
      id: p.id,
      scheduledFor: new Date(Date.now() - 60000).toISOString(),
    });
    expect((await getPost(p.id)).status).toBe("DRAFT");
    await confirmAction(approval.approvalId);
    await expect(confirmAction(approval.approvalId)).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect((await getPost(p.id)).status).toBe("SCHEDULED");
  });
  it("invalide le récapitulatif si le texte est modifié ensuite", async () => {
    const p = await draft();
    const approval = await previewAction("publish_post", { id: p.id });
    await savePost(
      {
        profileId: "fixture-lots",
        text: "Autre texte",
        accountIds: [accountId],
      },
      p.id,
    );
    await expect(confirmAction(approval.approvalId)).rejects.toMatchObject({
      code: "ACTION_CHANGED",
    });
  });
  it("publie une cible une fois malgré des workers concurrents et un rappel", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 99 } }),
      );
    vi.stubGlobal("fetch", fetch);
    const p = await draft();
    await schedulePost(
      p.id,
      new Date(Date.now() - 1000).toISOString(),
      p.revision,
    );
    const scheduled = await getPost(p.id);
    const target = scheduled.targets[0]!;
    await Promise.all([
      publishTarget(target.id, scheduled.revision),
      publishTarget(target.id, scheduled.revision),
    ]);
    await publishTarget(target.id, scheduled.revision);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await getPost(p.id)).status).toBe("PUBLISHED");
  });
  it("une ancienne révision ne peut pas publier un brouillon reprogrammé", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const p = await draft();
    await schedulePost(
      p.id,
      new Date(Date.now() + 3600000).toISOString(),
      p.revision,
    );
    const a = await getPost(p.id);
    await publishTarget(a.targets[0]!.id, p.revision);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("ne retente jamais aveuglément une livraison inconnue", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("lost response"));
    vi.stubGlobal("fetch", fetch);
    const p = await draft();
    await schedulePost(
      p.id,
      new Date(Date.now() - 1000).toISOString(),
      p.revision,
    );
    const a = await getPost(p.id);
    await publishTarget(a.targets[0]!.id, a.revision);
    await publishTarget(a.targets[0]!.id, a.revision);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await getPost(p.id)).targets[0]?.error).toBe("DELIVERY_UNKNOWN");
  });
});
describe("messagerie et automatisations", () => {
  it("déduplique un DM, conserve un seul non-lu et arrête la séquence après réponse", async () => {
    const now = new Date();
    const incoming = {
      externalId: "message-1",
      conversationId: "thread",
      senderId: "person",
      name: "Contact",
      text: "Bonjour",
      sentAt: now,
    };
    const a = await ingestMessage(accountId, incoming);
    const b = await ingestMessage(accountId, incoming);
    expect(a.newMessage).toBe(true);
    expect(b.newMessage).toBe(false);
    expect(
      (
        await db.conversation.findUniqueOrThrow({
          where: { id: a.conversationId },
        })
      ).unread,
    ).toBe(1);
    const c = await db.contact.findUniqueOrThrow({
      where: {
        accountId_platformUserId: { accountId, platformUserId: "person" },
      },
    });
    const sequence = await db.sequence.create({
      data: {
        accountId,
        name: "Suite",
        trigger: "MANUAL",
        status: "ACTIVE",
        approvedAt: now,
        steps: { create: { order: 0, delayMinutes: 0, message: "Relance" } },
      },
    });
    const e = await db.enrollment.create({
      data: {
        sequenceId: sequence.id,
        contactId: c.id,
        nextRunAt: now,
        startedAt: new Date(now.getTime() - 1000),
      },
    });
    await ingestMessage(accountId, {
      ...incoming,
      externalId: "message-2",
      sentAt: new Date(now.getTime() + 1),
    });
    expect(
      (await db.enrollment.findUniqueOrThrow({ where: { id: e.id } })).status,
    ).toBe("STOPPED_REPLY");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await runSequences();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("exclut les contacts Meta hors fenêtre de l’aperçu de diffusion", async () => {
    const a = await storeAccount(
      "INSTAGRAM",
      "fixture-lots",
      "fixture-ig",
      "Compte IG",
      "fixture-token",
    );
    const c = await db.contact.create({
      data: {
        accountId: a.id,
        platformUserId: "contact",
        name: "Contact",
        tags: ["client"],
      },
    });
    await db.conversation.create({
      data: {
        accountId: a.id,
        contactId: c.id,
        externalId: "old",
        windowExpiresAt: new Date(Date.now() - 1),
      },
    });
    expect(await previewAudience(a.id, { tag: "client" })).toMatchObject({
      eligible: 0,
      excluded: 1,
      total: 1,
    });
  });
  it("ne crée ni envoi ni activation à l’enregistrement d’une séquence", async () => {
    const s = await runTool("create_sequence", {
      accountId,
      name: "Relance",
      steps: [{ delayMinutes: 60, message: "Bonjour" }],
    });
    expect(s.status).toBe("PAUSED");
    expect(s.approvedAt).toBeNull();
    expect(await db.enrollment.count({ where: { sequenceId: s.id } })).toBe(0);
  });
});
describe("statistiques disponibles", () => {
  it("conserve les mesures absentes à null, sans zéro ni double comptage des relevés", async () => {
    const p = await db.externalPost.create({
      data: {
        accountId,
        externalId: "post-fixture",
        type: "POST",
        publishedAt: new Date(),
        caption: "Test",
      },
    });
    await db.metricSnapshot.create({
      data: {
        externalPostId: p.id,
        takenAt: new Date(Date.now() - 1000),
        likes: 2,
      },
    });
    await db.metricSnapshot.create({
      data: { externalPostId: p.id, takenAt: new Date(), likes: 5 },
    });
    const result = await analyticsSummary(30, accountId);
    expect(result.current.likes).toBe(5);
    expect(result.current.views).toBeNull();
    expect(result.postCount).toBe(1);
  });
});
describe("activation explicite et traitements automatiques", () => {
  it("envoie un seul DM privé par règle/commentaire même sur plusieurs cycles", async () => {
    const a = await storeAccount(
      "INSTAGRAM",
      "fixture-lots",
      "fixture-ig-rule",
      "Compte de recette",
      "fixture-token",
    );
    const rule = await runTool("create_comment_automation", {
      accountId: a.id,
      keywords: ["catalogue"],
      dmMessage: "Voici le catalogue",
    });
    await db.engagement.create({
      data: {
        accountId: a.id,
        externalId: "comment-rule",
        text: "Le catalogue SVP",
        authorHandle: "Contact",
        authorId: "fixture-contact",
      },
    });
    const transport = vi
      .fn()
      .mockResolvedValue(Response.json({ message_id: "fixture-dm" }));
    vi.stubGlobal("fetch", transport);
    await runCommentAutomations();
    expect(transport).not.toHaveBeenCalled();
    const approval = await previewAction("activate_automation", {
      kind: "comment",
      id: rule.id,
    });
    await confirmAction(approval.approvalId);
    await runCommentAutomations();
    await runCommentAutomations();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(
      (
        await db.automationRun.findFirstOrThrow({
          where: { automationId: rule.id },
        })
      ).result,
    ).toBe("COMPLETED");
  });
  it("accueille une nouvelle conversation une seule fois après activation", async () => {
    const rule = await runTool("create_welcome_rule", {
      accountId,
      message: "Bienvenue",
      qualifyingQuestion: "Votre besoin ?",
    });
    const approval = await previewAction("activate_automation", {
      kind: "welcome",
      id: rule.id,
    });
    await confirmAction(approval.approvalId);
    await ingestMessage(accountId, {
      externalId: "welcome-in",
      conversationId: "welcome-thread",
      senderId: "welcome-person",
      name: "Contact",
      text: "Salut",
      sentAt: new Date(),
    });
    const transport = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 101 } }),
      );
    vi.stubGlobal("fetch", transport);
    await runWelcomeRules();
    await runWelcomeRules();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(JSON.parse(transport.mock.calls[0]![1].body).text).toBe(
      "Bienvenue\nVotre besoin ?",
    );
  });
  it("inscrit automatiquement un nouveau DM dans une séquence activée", async () => {
    const sequence = await runTool("create_sequence", {
      accountId,
      name: "Accueil en séquence",
      trigger: "NEW_DM",
      steps: [{ delayMinutes: 60, message: "Suivi" }],
    });
    const approval = await previewAction("activate_automation", {
      kind: "sequence",
      id: sequence.id,
    });
    await confirmAction(approval.approvalId);
    await ingestMessage(accountId, {
      externalId: "sequence-in",
      conversationId: "sequence-thread",
      senderId: "sequence-person",
      name: "Contact",
      text: "Bonjour",
      sentAt: new Date(),
    });
    const transport = vi.fn();
    vi.stubGlobal("fetch", transport);
    await runSequences();
    expect(
      await db.enrollment.count({
        where: { sequenceId: sequence.id, status: "ACTIVE" },
      }),
    ).toBe(1);
    expect(transport).not.toHaveBeenCalled();
  });
  it("fige une audience puis journalise une diffusion cadencée", async () => {
    await ingestMessage(accountId, {
      externalId: "broadcast-in",
      conversationId: "broadcast-thread",
      senderId: "broadcast-person",
      name: "Contact",
      text: "Bonjour",
      sentAt: new Date(),
    });
    const broadcast = await runTool("create_broadcast", {
      accountId,
      message: "Message approuvé",
      audienceFilter: {},
    });
    const approval = await previewAction("send_broadcast", {
      id: broadcast.id,
    });
    expect(approval.summary.audience.eligible).toBe(1);
    await confirmAction(approval.approvalId);
    const transport = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, result: { message_id: 102 } }),
      );
    vi.stubGlobal("fetch", transport);
    await runBroadcasts();
    await runBroadcasts();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(
      (await db.broadcast.findUniqueOrThrow({ where: { id: broadcast.id } }))
        .status,
    ).toBe("COMPLETED");
    expect(
      (
        await db.broadcastRecipient.findFirstOrThrow({
          where: { broadcastId: broadcast.id },
        })
      ).status,
    ).toBe("SENT");
  });
  it("crée une campagne Meta en pause même si un champ de statut est injecté", async () => {
    const account = await storeAccount(
      "FACEBOOK",
      "fixture-lots",
      "fixture-page",
      "Page de recette",
      "fixture-token",
    );
    const transport = vi.fn().mockResolvedValue(Response.json({ id: "98765" }));
    vi.stubGlobal("fetch", transport);
    const approval = await previewAction("create_campaign", {
      accountId: account.id,
      adAccountId: "act_123",
      type: "campaign",
      name: "Recette",
      data: { objective: "OUTCOME_ENGAGEMENT", status: "ACTIVE" },
    });
    expect(transport).not.toHaveBeenCalled();
    const result = await confirmAction(approval.approvalId);
    expect(result).toMatchObject({ status: "PAUSED" });
    expect(JSON.parse(transport.mock.calls[0]![1].body).status).toBe("PAUSED");
  });
  it("consomme un state OAuth PKCE une seule fois et chiffre le jeton obtenu", async () => {
    vi.stubEnv("TIKTOK_CLIENT_KEY", "fixture-client");
    vi.stubEnv("TIKTOK_CLIENT_SECRET", "fixture-secret");
    vi.stubEnv("RELAY_URL", "https://relay.example");
    const connect = await getConnectUrl("TIKTOK", "fixture-lots");
    const url = new URL(connect.url);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const transport = vi.fn().mockResolvedValue(
      Response.json({
        access_token: "fixture-access",
        refresh_token: "fixture-refresh",
        open_id: "fixture-tiktok",
        expires_in: 3600,
      }),
    );
    vi.stubGlobal("fetch", transport);
    await oauthCallback(
      "tiktok",
      url.searchParams.get("state")!,
      "fixture-code",
    );
    await expect(
      oauthCallback("tiktok", url.searchParams.get("state")!, "fixture-code"),
    ).rejects.toMatchObject({ code: "INVALID_OAUTH_STATE" });
    expect(transport).toHaveBeenCalledTimes(1);
    const account = await db.account.findUniqueOrThrow({
      where: {
        platform_externalId: {
          platform: "TIKTOK",
          externalId: "fixture-tiktok",
        },
      },
    });
    expect(account.tokenEnc).not.toContain("fixture-access");
  });
  it("un ancien message reçu tard ne raccourcit pas une fenêtre déjà ouverte", async () => {
    const initial = await ingestMessage(accountId, {
      externalId: "fresh",
      conversationId: "order-thread",
      senderId: "order-person",
      name: "Contact",
      text: "Récent",
      sentAt: new Date(),
    });
    const before = await db.conversation.findUniqueOrThrow({
      where: { id: initial.conversationId },
    });
    await ingestMessage(accountId, {
      externalId: "old",
      conversationId: "order-thread",
      senderId: "order-person",
      name: "Contact",
      text: "Ancien",
      sentAt: new Date(Date.now() - 2 * 86400_000),
    });
    expect(
      (
        await db.conversation.findUniqueOrThrow({
          where: { id: initial.conversationId },
        })
      ).windowExpiresAt,
    ).toEqual(before.windowExpiresAt);
  });
});
