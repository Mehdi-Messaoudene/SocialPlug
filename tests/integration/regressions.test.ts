import { beforeEach, afterEach, afterAll, it, expect, vi } from "vitest";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import { savePost, getPost, schedulePost } from "../../packages/core/src/posts";
import { recoverInterruptedWork } from "../../packages/core/src/runtime";
import {
  runTool,
  previewAction,
  confirmAction,
} from "../../packages/core/src/operations";
import { ingestMessage } from "../../packages/core/src/inbox";
import {
  enroll,
  runSequences,
  runBroadcasts,
} from "../../packages/core/src/automations";
const db = getDb();
const profiles = ["fixture-review", "fixture-review-other"];
it("fige les destinataires approuvés même si un contact arrive pendant la confirmation", async () => {
  await ingestMessage(accountId, {
    externalId: "frozen-in",
    conversationId: "frozen-thread",
    senderId: "frozen-contact",
    name: "Contact approuvé",
    text: "Bonjour",
    sentAt: new Date(),
  });
  const b = await runTool("create_broadcast", {
    accountId,
    message: "Audience approuvée",
    audienceFilter: {},
  });
  const approval = await previewAction("send_broadcast", { id: b.id });
  const update = db.actionApproval.updateMany.bind(db.actionApproval);
  const approvals = db.actionApproval as unknown as {
    updateMany: (
      args: Parameters<typeof update>[0],
    ) => Promise<{ count: number }>;
  };
  vi.spyOn(approvals, "updateMany").mockImplementationOnce(
    async (...args: any[]) => {
      const result = await update(args[0]);
      await ingestMessage(accountId, {
        externalId: "new-in",
        conversationId: "new-thread",
        senderId: "new-contact",
        name: "Contact arrivé après validation",
        text: "Bonjour",
        sentAt: new Date(),
      });
      return result;
    },
  );
  await confirmAction(approval.approvalId);
  const recipients = await db.broadcastRecipient.findMany({
    where: { broadcastId: b.id },
    include: { contact: true },
  });
  expect(recipients.map((r) => r.contact.name)).toEqual(["Contact approuvé"]);
});
let accountId: string;
it("ne laisse pas une publication déjà délivrée bloquée en programmation", async () => {
  const p = await draft();
  await db.post.update({ where: { id: p.id }, data: { status: "PUBLISHED" } });
  await db.postTarget.updateMany({
    where: { postId: p.id },
    data: { status: "PUBLISHED", externalPostId: "published" },
  });
  await expect(
    schedulePost(p.id, new Date().toISOString(), p.revision),
  ).rejects.toMatchObject({ code: "POST_ALREADY_DELIVERED" });
  expect((await getPost(p.id)).status).toBe("PUBLISHED");
});
it("récupère les états interrompus sans réenvoyer les livraisons incertaines", async () => {
  const p = await draft();
  await db.post.update({
    where: { id: p.id },
    data: {
      status: "PUBLISHING",
      approvedAt: new Date(),
      scheduledFor: new Date(),
    },
  });
  await db.postTarget.updateMany({
    where: { postId: p.id },
    data: { status: "PUBLISHING" },
  });
  const yt = await storeAccount(
    "YOUTUBE",
    profiles[0]!,
    "fixture-review-recovery-yt",
    "YouTube",
    "fixture-token",
  );
  const y = await savePost({
    profileId: profiles[0],
    text: "Vidéo",
    accountIds: [yt.id],
  });
  await db.post.update({
    where: { id: y.id },
    data: {
      status: "PUBLISHING",
      approvedAt: new Date(),
      scheduledFor: new Date(),
    },
  });
  await db.postTarget.updateMany({
    where: { postId: y.id },
    data: {
      status: "PUBLISHING",
      platformOptions: {
        _checkpoint: { session: "https://www.googleapis.com/upload/fixture" },
      },
    },
  });
  await ingestMessage(accountId, {
    externalId: "recovery-in",
    conversationId: "recovery-thread",
    senderId: "recovery-contact",
    name: "Contact",
    text: "Bonjour",
    sentAt: new Date(),
  });
  const contact = await db.contact.findFirstOrThrow({ where: { accountId } });
  const sequence = await runTool("create_sequence", {
    accountId,
    name: "Interrompue",
    steps: [{ delayMinutes: 0, message: "Suite" }],
  });
  await db.enrollment.create({
    data: {
      sequenceId: sequence.id,
      contactId: contact.id,
      nextRunAt: new Date(),
      status: "SENDING",
    },
  });
  const broadcast = await db.broadcast.create({
    data: {
      accountId,
      message: "Interrompue",
      audienceFilter: {},
      status: "QUEUED",
      approvedAt: new Date(),
      recipients: { create: { contactId: contact.id, status: "SENDING" } },
    },
  });
  const transport = vi.fn();
  vi.stubGlobal("fetch", transport);
  await recoverInterruptedWork();
  expect(await getPost(p.id)).toMatchObject({
    status: "FAILED",
    targets: [{ status: "FAILED", error: "DELIVERY_UNKNOWN" }],
  });
  expect(await getPost(y.id)).toMatchObject({
    status: "FAILED",
    targets: [{ status: "FAILED", error: "RESUMABLE_UPLOAD_RETRY" }],
  });
  expect(
    (
      await db.enrollment.findFirstOrThrow({
        where: { sequenceId: sequence.id },
      })
    ).status,
  ).toBe("FAILED_REVIEW");
  expect(
    await db.broadcastRecipient.findFirstOrThrow({
      where: { broadcastId: broadcast.id },
    }),
  ).toMatchObject({ status: "FAILED_REVIEW", error: "DELIVERY_UNKNOWN" });
  expect(transport).not.toHaveBeenCalled();
});
async function clean() {
  await db.post.deleteMany({ where: { profileId: { in: profiles } } });
  await db.account.deleteMany({ where: { profileId: { in: profiles } } });
  await db.profile.deleteMany({ where: { id: { in: profiles } } });
}
beforeEach(async () => {
  await clean();
  await db.profile.createMany({
    data: profiles.map((id) => ({ id, name: id })),
  });
  accountId = (
    await storeAccount(
      "TELEGRAM",
      profiles[0]!,
      "fixture-review-chat",
      "Recette",
      "fixture-token",
      undefined,
      undefined,
      { chatId: "fixture-review-chat" },
    )
  ).id;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await clean();
  await db.$disconnect();
});
const draft = () =>
  savePost({
    profileId: profiles[0],
    text: "Brouillon de recette",
    accountIds: [accountId],
  });
const approve = async (operation: string, input: Record<string, unknown>) =>
  confirmAction((await previewAction(operation, input)).approvalId);

it("conserve le nouveau profil du brouillon et ses comptes après rechargement", async () => {
  const other = await storeAccount(
    "TELEGRAM",
    profiles[1]!,
    "fixture-review-other-chat",
    "Autre profil",
    "fixture-token",
  );
  const p = await draft();
  await savePost(
    { profileId: profiles[1], text: "Déplacé", accountIds: [other.id] },
    p.id,
  );
  const actual = await getPost(p.id);
  expect(actual.profileId).toBe(profiles[1]);
  expect(actual.targets[0]?.accountId).toBe(other.id);
});
it("ne crée pas silencieusement un autre post quand le brouillon a été supprimé", async () => {
  await expect(
    savePost(
      {
        profileId: profiles[0],
        text: "Modification tardive",
        accountIds: [accountId],
      },
      "fixture-review-missing",
    ),
  ).rejects.toBeDefined();
});
it("arrête une séquence si la réponse arrive pendant l’appel distant", async () => {
  const incoming = await ingestMessage(accountId, {
    externalId: "initial",
    conversationId: "review-thread",
    senderId: "review-contact",
    name: "Contact",
    text: "Bonjour",
    sentAt: new Date(Date.now() - 1000),
  });
  const c = await db.conversation.findUniqueOrThrow({
    where: { id: incoming.conversationId },
  });
  const s = await runTool("create_sequence", {
    accountId,
    name: "Relance",
    steps: [
      { delayMinutes: 0, message: "Étape 1" },
      { delayMinutes: 0, message: "Étape 2" },
    ],
  });
  await approve("activate_automation", { kind: "sequence", id: s.id });
  await enroll(s.id, c.contactId);
  const fetch = vi.fn().mockImplementation(async () => {
    await ingestMessage(accountId, {
      externalId: "reply-during-send",
      conversationId: "review-thread",
      senderId: "review-contact",
      name: "Contact",
      text: "Stop",
      sentAt: new Date(),
    });
    return Response.json({ ok: true, result: { message_id: 100 } });
  });
  vi.stubGlobal("fetch", fetch);
  await runSequences();
  expect(
    (await db.enrollment.findFirstOrThrow({ where: { sequenceId: s.id } }))
      .status,
  ).toBe("STOPPED_REPLY");
  await runSequences();
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("met aussi en pause la relance automatique liée à une règle de commentaire", async () => {
  const a = await storeAccount(
    "INSTAGRAM",
    profiles[0]!,
    "fixture-review-ig",
    "IG",
    "fixture-token",
  );
  const rule = await runTool("create_comment_automation", {
    accountId: a.id,
    keywords: ["catalogue"],
    dmMessage: "Voici",
    followUp: "Un besoin ?",
  });
  await approve("activate_automation", { kind: "comment", id: rule.id });
  await runTool("pause_automation", { kind: "comment", id: rule.id });
  expect(
    await db.sequence.findUniqueOrThrow({ where: { id: rule.sequenceId } }),
  ).toMatchObject({ status: "PAUSED", approvedAt: null });
});
it("invalide l’ancienne relance lorsqu’une règle est modifiée", async () => {
  const a = await storeAccount(
    "INSTAGRAM",
    profiles[0]!,
    "fixture-review-ig",
    "IG",
    "fixture-token",
  );
  const data = {
    accountId: a.id,
    keywords: ["catalogue"],
    dmMessage: "Voici",
    followUp: "Ancienne relance",
  };
  const rule = await runTool("create_comment_automation", data);
  await approve("activate_automation", { kind: "comment", id: rule.id });
  await runTool("update_comment_automation", {
    ...data,
    id: rule.id,
    followUp: "Nouvelle relance",
  });
  expect(
    (await db.sequence.findUniqueOrThrow({ where: { id: rule.sequenceId } }))
      .status,
  ).toBe("PAUSED");
});
it("interdit de déplacer une séquence vers un autre compte avec des inscriptions existantes", async () => {
  const other = await storeAccount(
    "TELEGRAM",
    profiles[0]!,
    "fixture-review-other-chat",
    "Autre compte",
    "fixture-token",
  );
  const s = await runTool("create_sequence", {
    accountId,
    name: "Séquence",
    steps: [{ delayMinutes: 60, message: "Bonjour" }],
  });
  await expect(
    runTool("update_sequence", {
      id: s.id,
      accountId: other.id,
      name: "Déplacée",
      steps: [{ delayMinutes: 60, message: "Bonjour" }],
    }),
  ).rejects.toMatchObject({ code: "SEQUENCE_ACCOUNT_LOCKED" });
});
it("respecte la cadence de diffusion malgré deux cycles rapprochés", async () => {
  for (let i = 0; i < 2; i++)
    await ingestMessage(accountId, {
      externalId: "message-" + i,
      conversationId: "review-thread-" + i,
      senderId: "review-contact-" + i,
      name: "Contact " + i,
      text: "Bonjour",
      sentAt: new Date(),
    });
  const b = await runTool("create_broadcast", {
    accountId,
    message: "Diffusion",
    audienceFilter: {},
  });
  await approve("send_broadcast", { id: b.id });
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({ ok: true, result: { message_id: 123 } }),
    );
  vi.stubGlobal("fetch", fetch);
  await runBroadcasts();
  await runBroadcasts();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(
    await db.broadcastRecipient.count({
      where: { broadcastId: b.id, status: "PENDING" },
    }),
  ).toBe(1);
});
it("retire les checkpoints de la vidéo dépubliée avant une nouvelle publication", async () => {
  const yt = await storeAccount(
    "YOUTUBE",
    profiles[0]!,
    "fixture-review-yt",
    "YouTube",
    "fixture-token",
  );
  const p = await savePost({
    profileId: profiles[0],
    text: "Vidéo",
    accountIds: [yt.id],
  });
  await db.post.update({
    where: { id: p.id },
    data: {
      status: "PUBLISHED",
      approvedAt: new Date(),
      scheduledFor: new Date(),
    },
  });
  await db.postTarget.updateMany({
    where: { postId: p.id },
    data: {
      status: "PUBLISHED",
      externalPostId: "old-video",
      publishedAt: new Date(),
      platformOptions: {
        title: "Vidéo",
        _checkpoint: { videoId: "old-video", session: "old-upload" },
      },
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
  );
  await approve("unpublish_post", { id: p.id });
  const actual = await getPost(p.id);
  expect(actual).toMatchObject({
    status: "DRAFT",
    scheduledFor: null,
    approvedAt: null,
  });
  expect(actual.targets[0]).toMatchObject({
    publishedAt: null,
    externalPostId: null,
    platformOptions: { title: "Vidéo" },
  });
  expect(actual.targets[0]!.platformOptions).not.toHaveProperty("_checkpoint");
});
