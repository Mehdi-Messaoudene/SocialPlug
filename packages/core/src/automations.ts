import { getDb } from "../../db/src/index";
import { getAdapter } from "./accounts";
import { DomainError, type Remote } from "./domain";
import { canSend, sendToConversation } from "./inbox";
export function keywordMatches(text: string, keywords: string[]) {
  const normalized = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr");
  return keywords.some((k) => {
    const word = k
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("fr")
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (
      word.length > 0 &&
      new RegExp(`(^|[^\\p{L}\\p{N}])${word}($|[^\\p{L}\\p{N}])`, "u").test(
        normalized,
      )
    );
  });
}
export async function previewAudience(
  accountId: string,
  filter: Remote = {},
  template?: Remote,
) {
  const account = await getDb().account.findUniqueOrThrow({
    where: { id: accountId },
  });
  if (
    !["INSTAGRAM", "FACEBOOK", "WHATSAPP", "TELEGRAM"].includes(
      account.platform,
    )
  )
    throw new DomainError("MESSAGING_UNSUPPORTED");
  const contacts = await getDb().contact.findMany({
    where: {
      accountId,
      ...(filter.tag ? { tags: { has: String(filter.tag) } } : {}),
    },
    include: { conversations: { orderBy: { lastMessageAt: "desc" }, take: 1 } },
    take: 10000,
  });
  const included = [];
  let excluded = 0;
  for (const contact of contacts) {
    const conversation = contact.conversations[0];
    if (
      !conversation ||
      (filter.lastDays &&
        conversation.lastMessageAt <
          new Date(Date.now() - Number(filter.lastDays) * 86400_000)) ||
      !canSend(account.platform, conversation.windowExpiresAt, template)
    ) {
      excluded++;
      continue;
    }
    included.push({
      contactId: contact.id,
      conversationId: conversation.id,
      name: contact.name,
    });
  }
  return {
    included,
    eligible: included.length,
    excluded,
    total: contacts.length,
  };
}
export async function runCommentAutomations() {
  const db = getDb();
  const rules = await db.commentAutomation.findMany({
    where: { status: "ACTIVE", approvedAt: { not: null } },
    include: { account: true },
  });
  for (const rule of rules) {
    if (!["INSTAGRAM", "FACEBOOK"].includes(rule.account.platform)) continue;
    const rows = await db.engagement.findMany({
      where: {
        accountId: rule.accountId,
        handled: false,
        createdAt: { gte: new Date(Date.now() - 7 * 86400_000) },
        ...(rule.postScope ? { post: { externalId: rule.postScope } } : {}),
      },
      take: 100,
    });
    for (const e of rows) {
      if (
        e.authorId === rule.account.externalId ||
        !keywordMatches(e.text, rule.keywords)
      )
        continue;
      const claim = await db.automationRun.createMany({
        data: [
          { automationId: rule.id, engagementId: e.id, result: "SENDING" },
        ],
        skipDuplicates: true,
      });
      if (!claim.count) continue;
      try {
        const a = await getAdapter(rule.accountId);
        if (!a.privateReply) throw new DomainError("UNSUPPORTED");
        await a.privateReply(
          e.externalId,
          rule.dmMessage + (rule.buttonUrl ? `\n${rule.buttonUrl}` : ""),
        );
        await db.automationRun.update({
          where: {
            automationId_engagementId: {
              automationId: rule.id,
              engagementId: e.id,
            },
          },
          data: { result: "DM_SENT" },
        });
        if (rule.publicReply && a.replyComment)
          await a.replyComment(e.externalId, rule.publicReply);
        await db.engagement.update({
          where: { id: e.id },
          data: { handled: true },
        });
        if (rule.sequenceId && e.authorId) {
          const contact = await db.contact.upsert({
            where: {
              accountId_platformUserId: {
                accountId: rule.accountId,
                platformUserId: e.authorId,
              },
            },
            create: {
              accountId: rule.accountId,
              platformUserId: e.authorId,
              name: e.authorHandle,
              tags: [],
            },
            update: {},
          });
          await enroll(rule.sequenceId, contact.id);
        }
        await db.automationRun.update({
          where: {
            automationId_engagementId: {
              automationId: rule.id,
              engagementId: e.id,
            },
          },
          data: { result: "COMPLETED" },
        });
      } catch (error) {
        await db.automationRun.update({
          where: {
            automationId_engagementId: {
              automationId: rule.id,
              engagementId: e.id,
            },
          },
          data: {
            result: "FAILED_REVIEW",
            error: error instanceof DomainError ? error.code : "INTERNAL_ERROR",
          },
        });
      }
    }
  }
}
export async function runWelcomeRules() {
  const db = getDb();
  for (const rule of await db.welcomeRule.findMany({
    where: { status: "ACTIVE", approvedAt: { not: null } },
  })) {
    for (const c of await db.conversation.findMany({
      where: {
        accountId: rule.accountId,
        welcomedAt: null,
        windowExpiresAt: { gt: new Date() },
        lastMessageAt: { gte: rule.approvedAt! },
      },
      take: 100,
    })) {
      const claim = await db.conversation.updateMany({
        where: { id: c.id, welcomedAt: null },
        data: { welcomedAt: new Date() },
      });
      if (!claim.count) continue;
      try {
        await sendToConversation(
          c.id,
          rule.message +
            (rule.qualifyingQuestion ? `\n${rule.qualifyingQuestion}` : ""),
        );
      } catch (error) {
        await db.notification.create({
          data: {
            kind: "WELCOME_FAILED",
            message: `Accueil non envoyé (${error instanceof DomainError ? error.code : "INTERNAL_ERROR"}). Vérifier avant de retenter.`,
          },
        });
      }
    }
  }
}
export async function enroll(sequenceId: string, contactId: string) {
  const sequence = await getDb().sequence.findUniqueOrThrow({
    where: { id: sequenceId },
    include: { steps: { orderBy: { order: "asc" } } },
  });
  const contact = await getDb().contact.findUniqueOrThrow({
    where: { id: contactId },
  });
  if (
    contact.accountId !== sequence.accountId ||
    sequence.status !== "ACTIVE" ||
    !sequence.approvedAt ||
    !sequence.steps.length
  )
    throw new DomainError("INVALID_ENROLLMENT");
  return getDb().enrollment.upsert({
    where: { sequenceId_contactId: { sequenceId, contactId } },
    create: {
      sequenceId,
      contactId,
      nextRunAt: new Date(Date.now() + sequence.steps[0]!.delayMinutes * 60000),
    },
    update: {},
  });
}
export async function runSequences() {
  const db = getDb();
  for (const sequence of await db.sequence.findMany({
    where: { status: "ACTIVE", approvedAt: { not: null }, trigger: "NEW_DM" },
  })) {
    const contacts = await db.contact.findMany({
      where: {
        accountId: sequence.accountId,
        conversations: {
          some: {
            lastMessageAt: { gte: sequence.approvedAt! },
            messages: {
              some: { direction: "IN", sentAt: { gte: sequence.approvedAt! } },
            },
          },
        },
        enrollments: { none: { sequenceId: sequence.id } },
      },
      take: 100,
    });
    for (const contact of contacts) await enroll(sequence.id, contact.id);
  }
  for (const e of await db.enrollment.findMany({
    where: {
      status: "ACTIVE",
      nextRunAt: { lte: new Date() },
      sequence: { status: "ACTIVE", approvedAt: { not: null } },
    },
    include: {
      sequence: { include: { steps: { orderBy: { order: "asc" } } } },
      contact: {
        include: {
          conversations: { orderBy: { lastMessageAt: "desc" }, take: 1 },
        },
      },
    },
    take: 100,
  })) {
    const step = e.sequence.steps[e.currentStep];
    if (!step) {
      await db.enrollment.updateMany({
        where: { id: e.id, status: "ACTIVE" },
        data: { status: "COMPLETED" },
      });
      continue;
    }
    const claim = await db.enrollment.updateMany({
      where: { id: e.id, status: "ACTIVE", currentStep: e.currentStep },
      data: { status: "SENDING" },
    });
    if (!claim.count) continue;
    try {
      const incoming = await db.message.findFirst({
        where: {
          conversation: { contactId: e.contactId },
          direction: "IN",
          sentAt: { gt: e.startedAt },
        },
      });
      if (incoming) {
        await db.enrollment.update({
          where: { id: e.id },
          data: { status: "STOPPED_REPLY" },
        });
        continue;
      }
      const conversation = e.contact.conversations[0];
      if (!conversation) throw new DomainError("NO_CONVERSATION");
      await sendToConversation(
        conversation.id,
        step.message,
        step.template as Remote | undefined,
      );
      const next = e.sequence.steps[e.currentStep + 1];
      await db.enrollment.updateMany({
        where: { id: e.id, status: "SENDING" },
        data: {
          currentStep: { increment: 1 },
          status: next ? "ACTIVE" : "COMPLETED",
          nextRunAt: new Date(Date.now() + (next?.delayMinutes ?? 0) * 60000),
        },
      });
    } catch (error) {
      await db.enrollment.updateMany({
        where: { id: e.id, status: "SENDING" },
        data: { status: "FAILED_REVIEW" },
      });
    }
  }
}
export async function runBroadcasts() {
  const db = getDb();
  for (const b of await db.broadcast.findMany({
    where: {
      status: "QUEUED",
      approvedAt: { not: null },
      OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }],
    },
    take: 10,
  })) {
    const recipient = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Broadcast" WHERE id=${b.id} FOR UPDATE`;
      const current = await tx.broadcast.findUnique({ where: { id: b.id } });
      const now = new Date();
      if (
        !current ||
        current.status !== "QUEUED" ||
        !current.approvedAt ||
        (current.scheduledFor && current.scheduledFor > now)
      )
        return null;
      // Une seule livraison en vol, même si plusieurs cycles ou workers se chevauchent.
      if (
        await tx.broadcastRecipient.count({
          where: { broadcastId: b.id, status: "SENDING" },
        })
      )
        return null;
      const next = await tx.broadcastRecipient.findFirst({
        where: { broadcastId: b.id, status: "PENDING" },
        orderBy: { id: "asc" },
        include: {
          contact: {
            include: {
              conversations: { orderBy: { lastMessageAt: "desc" }, take: 1 },
            },
          },
        },
      });
      if (!next) {
        const failed = await tx.broadcastRecipient.count({
          where: { broadcastId: b.id, status: "FAILED_REVIEW" },
        });
        await tx.broadcast.update({
          where: { id: b.id },
          data: { status: failed ? "FAILED_REVIEW" : "COMPLETED" },
        });
        return null;
      }
      if (current.nextSendAt && current.nextSendAt > now) return null;
      await tx.broadcastRecipient.update({
        where: { id: next.id },
        data: { status: "SENDING" },
      });
      await tx.broadcast.update({
        where: { id: b.id },
        data: { nextSendAt: new Date(now.getTime() + 15_000) },
      });
      return next;
    });
    if (!recipient) continue;
    try {
      const c = recipient.contact.conversations[0];
      if (!c) throw new DomainError("NO_CONVERSATION");
      await sendToConversation(
        c.id,
        b.message,
        b.template as Remote | undefined,
      );
      await db.broadcastRecipient.update({
        where: { id: recipient.id },
        data: { status: "SENT", sentAt: new Date() },
      });
    } catch (error) {
      await db.broadcastRecipient.update({
        where: { id: recipient.id },
        data: {
          status: "FAILED_REVIEW",
          error: error instanceof DomainError ? error.code : "INTERNAL_ERROR",
        },
      });
    }
  }
}
