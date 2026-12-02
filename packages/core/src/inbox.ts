import { getDb } from "../../db/src/index";
import { getAdapter } from "./accounts";
import { DomainError, type Remote } from "./domain";
const db = () => getDb();
export async function ingestMessage(
  accountId: string,
  input: {
    externalId: string;
    conversationId: string;
    senderId: string;
    name: string;
    text: string;
    sentAt: Date;
    direction?: "IN" | "OUT";
    attachments?: any;
  },
) {
  const parsed = input.sentAt.getTime();
  if (!Number.isFinite(parsed)) throw new DomainError("INVALID_MESSAGE_DATE");
  const time = new Date(Math.min(parsed, Date.now()));
  return db().$transaction(async (tx) => {
    const contact = await tx.contact.upsert({
      where: {
        accountId_platformUserId: { accountId, platformUserId: input.senderId },
      },
      create: {
        accountId,
        platformUserId: input.senderId,
        name: input.name,
        tags: [],
      },
      update: { name: input.name },
    });
    const conversation = await tx.conversation.upsert({
      where: {
        accountId_externalId: { accountId, externalId: input.conversationId },
      },
      create: {
        accountId,
        contactId: contact.id,
        externalId: input.conversationId,
        lastMessageAt: time,
      },
      update: {},
    });
    const created = await tx.message.createMany({
      data: [
        {
          conversationId: conversation.id,
          externalId: input.externalId,
          text: input.text,
          direction: input.direction ?? "IN",
          sentAt: time,
          attachments: input.attachments ?? [],
        },
      ],
      skipDuplicates: true,
    });
    if (created.count) {
      await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          ...(input.direction !== "OUT"
            ? {
                unread: { increment: 1 },
                windowExpiresAt: new Date(
                  Math.max(
                    conversation.windowExpiresAt?.getTime() ?? 0,
                    time.getTime() + 24 * 3600_000,
                  ),
                ),
              }
            : {}),
          lastMessageAt:
            time > conversation.lastMessageAt
              ? time
              : conversation.lastMessageAt,
        },
      });
      if (input.direction !== "OUT")
        await tx.enrollment.updateMany({
          where: {
            contactId: contact.id,
            status: { in: ["ACTIVE", "SENDING"] },
            startedAt: { lte: time },
          },
          data: { status: "STOPPED_REPLY" },
        });
    }
    return { conversationId: conversation.id, newMessage: created.count === 1 };
  });
}
export function canSend(
  platform: string,
  windowExpiresAt: Date | null,
  template?: Remote,
  now = new Date(),
) {
  if (
    ["INSTAGRAM", "FACEBOOK"].includes(platform) &&
    (!windowExpiresAt || windowExpiresAt <= now)
  )
    return false;
  if (
    platform === "WHATSAPP" &&
    (!windowExpiresAt || windowExpiresAt <= now) &&
    !template?.name
  )
    return false;
  return true;
}
export async function sendToConversation(
  id: string,
  text: string,
  template?: Remote,
) {
  const c = await db().conversation.findUniqueOrThrow({
    where: { id },
    include: { contact: true, account: true },
  });
  if (!canSend(c.account.platform, c.windowExpiresAt, template))
    throw new DomainError(
      "MESSAGE_WINDOW_CLOSED",
      "Fenêtre de 24 h fermée. WhatsApp exige alors un template approuvé.",
    );
  const adapter = await getAdapter(c.accountId);
  if (!adapter.sendMessage) throw new DomainError("UNSUPPORTED");
  const externalId = await adapter.sendMessage(
    c.contact.platformUserId,
    text,
    template,
  );
  if (!externalId) throw new DomainError("DELIVERY_UNKNOWN");
  await db().message.create({
    data: {
      conversationId: id,
      externalId,
      direction: "OUT",
      text,
      deliveryStatus: "SENT",
      attachments: template ? { template } : [],
    },
  });
  await db().conversation.update({
    where: { id },
    data: { lastMessageAt: new Date() },
  });
  return { externalId };
}
export async function ingestEngagement(
  accountId: string,
  input: Remote,
  externalPostId?: string,
) {
  const time = input.createdAt ? new Date(input.createdAt) : new Date();
  return db().engagement.upsert({
    where: {
      accountId_externalId: { accountId, externalId: String(input.externalId) },
    },
    create: {
      accountId,
      externalPostId,
      externalId: String(input.externalId),
      kind: ["COMMENT", "REPLY", "MENTION"].includes(input.kind)
        ? input.kind
        : "COMMENT",
      text: input.text ?? "",
      authorHandle: input.authorHandle ?? "",
      authorId: input.authorId,
      createdAt: Number.isNaN(time.getTime()) ? new Date() : time,
      parentExternalId: input.parentExternalId,
    },
    update: { text: input.text ?? "" },
  });
}
export async function syncConversations(accountId: string) {
  const account = await db().account.findUniqueOrThrow({
    where: { id: accountId },
  });
  const adapter = await getAdapter(accountId);
  if (!adapter.conversations) throw new DomainError("UNSUPPORTED");
  let count = 0;
  for (const c of await adapter.conversations()) {
    const participants = c.participants?.data ?? [];
    const contact =
      participants.find((p: Remote) => p.id !== account.externalId) ?? {};
    for (const m of [...(c.messages?.data ?? [])].reverse()) {
      if (!contact.id) continue;
      const r = await ingestMessage(accountId, {
        externalId: m.id,
        conversationId: c.id,
        senderId: contact.id,
        name: contact.name ?? contact.id,
        text: m.message ?? "",
        sentAt: new Date(m.created_time),
        direction: m.from?.id === account.externalId ? "OUT" : "IN",
      });
      if (r.newMessage) count++;
    }
  }
  return { count };
}
