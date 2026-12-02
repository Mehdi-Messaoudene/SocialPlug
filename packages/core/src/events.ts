import { createHash } from "node:crypto";
import { getDb } from "../../db/src/index";
import { credentials } from "./accounts";
import { telegram } from "./adapters/telegram";
import { ingestMessage, ingestEngagement } from "./inbox";
import type { Remote } from "./domain";
export async function pollTelegram(accountId: string) {
  const { account, credentials: c } = await credentials(accountId);
  const updates = await telegram(c.token, "getUpdates", {
    offset: c.meta.offset ?? 0,
    timeout: 0,
    limit: 100,
    allowed_updates: ["message", "channel_post", "edited_message"],
  });
  for (const update of updates) {
    const message =
      update.message ?? update.channel_post ?? update.edited_message;
    if (
      message?.from &&
      !message.from.is_bot &&
      message.chat?.type === "private"
    )
      await ingestMessage(accountId, {
        externalId: String(message.message_id),
        conversationId: String(message.chat.id),
        senderId: String(message.from.id),
        name: message.from.first_name ?? String(message.from.id),
        text: message.text ?? message.caption ?? "",
        sentAt: new Date(message.date * 1000),
        attachments: message.photo ?? message.video ?? [],
      });
    await getDb().account.update({
      where: { id: accountId },
      data: { meta: { ...c.meta, offset: update.update_id + 1 } },
    });
  }
  return { count: updates.length };
}
export async function processInbound(payload: Remote) {
  const db = getDb();
  const accounts = await db.account.findMany({
    where: { status: "CONNECTED" },
  });
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (payload.object === "whatsapp_business_account") {
        const v = change.value;
        const account = accounts.find(
          (a) =>
            a.platform === "WHATSAPP" &&
            a.externalId === v.metadata?.phone_number_id,
        );
        if (!account) continue;
        for (const m of v.messages ?? []) {
          const person = (v.contacts ?? []).find(
            (p: Remote) => p.wa_id === m.from,
          );
          await ingestMessage(account.id, {
            externalId: m.id,
            conversationId: m.from,
            senderId: m.from,
            name: person?.profile?.name ?? m.from,
            text: m.text?.body ?? `[${m.type}]`,
            sentAt: new Date(Number(m.timestamp) * 1000),
            attachments: m[m.type] ?? [],
          });
        }
        for (const s of v.statuses ?? [])
          await db.message.updateMany({
            where: {
              externalId: s.id,
              conversation: { accountId: account.id },
            },
            data: { deliveryStatus: String(s.status).toUpperCase() },
          });
      } else if (change.field === "comments" || change.field === "feed") {
        const v = change.value;
        const account = accounts.find(
          (a) =>
            a.platform ===
              (payload.object === "instagram" ? "INSTAGRAM" : "FACEBOOK") &&
            (a.externalId === entry.id ||
              (a.meta as Remote)?.pageId === entry.id),
        );
        if (!account || !(v.id ?? v.comment_id)) continue;
        const post = await db.externalPost.findUnique({
          where: {
            accountId_externalId: {
              accountId: account.id,
              externalId: String(v.media?.id ?? v.post_id ?? ""),
            },
          },
        });
        await ingestEngagement(
          account.id,
          {
            externalId: v.id ?? v.comment_id,
            text: v.text ?? v.message ?? "",
            authorId: v.from?.id,
            authorHandle: v.from?.username ?? v.from?.name ?? "",
            createdAt: new Date(
              Number(v.created_time ?? entry.time ?? Date.now() / 1000) * 1000,
            ),
          },
          post?.id,
        );
      }
    }
    for (const m of entry.messaging ?? []) {
      if (!m.message?.mid || m.message.is_echo) continue;
      const account = accounts.find(
        (a) =>
          a.platform ===
            (payload.object === "instagram" ? "INSTAGRAM" : "FACEBOOK") &&
          (a.externalId === m.recipient?.id ||
            (a.meta as Remote)?.pageId === m.recipient?.id),
      );
      if (!account || !m.sender?.id) continue;
      const existing = await db.conversation.findFirst({
        where: {
          accountId: account.id,
          contact: { platformUserId: m.sender.id },
        },
      });
      await ingestMessage(account.id, {
        externalId: m.message.mid,
        conversationId: existing?.externalId ?? m.sender.id,
        senderId: m.sender.id,
        name: m.sender.id,
        text: m.message.text ?? "",
        sentAt: new Date(m.timestamp ?? Date.now()),
        attachments: m.message.attachments ?? [],
      });
    }
  }
}
export async function processInboundEvents() {
  const db = getDb();
  for (const event of await db.inboundEvent.findMany({
    where: { processedAt: null, attempts: { lt: 5 } },
    orderBy: { receivedAt: "asc" },
    take: 100,
  })) {
    try {
      await processInbound(event.payload as Remote);
      await db.inboundEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date(), error: null },
      });
    } catch {
      await db.inboundEvent.update({
        where: { id: event.id },
        data: { attempts: { increment: 1 }, error: "PROCESSING_FAILED" },
      });
    }
  }
}
export const eventDigest = (payload: string) =>
  createHash("sha256").update(payload).digest("hex");
