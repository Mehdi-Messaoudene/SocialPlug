import { createHash } from "node:crypto";
import { z } from "zod";
import { getDb } from "../../db/src/index";
import { platforms, pollingDefaults } from "../../shared/src/index";
import {
  listAccounts,
  getAccount,
  connectTelegram,
  connectBluesky,
  connectWhatsapp,
  disconnectAccount,
  getConnectUrl,
  getAdapter,
  credentials,
} from "./accounts";
import {
  getPost,
  savePost,
  schedulePost,
  postSchema,
  aggregatePost,
} from "./posts";
import { uploadMedia, deleteMedia } from "./media";
import { syncAccount, analyticsSummary } from "./analytics";
import { previewAudience, enroll } from "./automations";
import { sendToConversation } from "./inbox";
import {
  adsRead,
  createAdEntity,
  updateAdEntity,
  adsCreateSchema,
} from "./ads";
import { graph } from "./adapters/http";
import { getHealth } from "./health";
import {
  DomainError,
  serializable,
  platformSchema,
  type Remote,
} from "./domain";
const db = () => getDb();
const canonical = (value: any): any =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
const digest = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(serializable(value))))
    .digest("hex");
const text = z.string().min(1).max(60000);
const id = z.string().min(1).max(200);
const schemas: Record<string, z.ZodType> = {
  publish_post: z.object({
    id,
    scheduledFor: z.string().datetime({ offset: true }).optional(),
  }),
  delete_post: z.object({ id }),
  unpublish_post: z.object({ id }),
  delete_media: z.object({ id }),
  delete_profile: z.object({ id }),
  send_message: z.object({
    conversationId: id,
    text,
    template: z.record(z.string(), z.json()).optional(),
  }),
  reply_to_engagement: z.object({ id, text }),
  hide_comment: z.object({ id }),
  delete_comment: z.object({ id }),
  activate_automation: z.object({
    kind: z.enum(["comment", "welcome", "sequence"]),
    id,
  }),
  send_broadcast: z.object({ id }),
  enroll_in_sequence: z.object({ sequenceId: id, contactId: id }),
  create_campaign: adsCreateSchema,
  create_ad_set: adsCreateSchema,
  create_ad: adsCreateSchema,
  update_campaign: z.object({
    accountId: id,
    externalId: id,
    data: z.record(z.string(), z.json()),
  }),
  update_ad_set: z.object({
    accountId: id,
    externalId: id,
    data: z.record(z.string(), z.json()),
  }),
  update_ad: z.object({
    accountId: id,
    externalId: id,
    data: z.record(z.string(), z.json()),
  }),
  boost_post: z.object({
    accountId: id,
    adAccountId: id,
    postId: id,
    name: text,
    dailyBudget: z.number().int().positive(),
    targeting: z.record(z.string(), z.json()),
    campaignId: id,
  }),
};
async function snapshot(operation: string, v: Remote) {
  if (operation === "enroll_in_sequence") {
    const [sequence, contact] = await Promise.all([
      db().sequence.findUniqueOrThrow({
        where: { id: v.sequenceId },
        include: { steps: { orderBy: { order: "asc" } } },
      }),
      db().contact.findUniqueOrThrow({ where: { id: v.contactId } }),
    ]);
    return { sequence, contact };
  }
  if (
    operation === "publish_post" ||
    operation === "delete_post" ||
    operation === "unpublish_post"
  )
    return getPost(v.id);
  if (operation === "send_message")
    return db().conversation.findUniqueOrThrow({
      where: { id: v.conversationId },
      include: {
        contact: true,
        account: { select: { username: true, platform: true } },
      },
    });
  if (
    ["reply_to_engagement", "hide_comment", "delete_comment"].includes(
      operation,
    )
  )
    return db().engagement.findUniqueOrThrow({ where: { id: v.id } });
  if (operation === "send_broadcast") {
    const b = await db().broadcast.findUniqueOrThrow({ where: { id: v.id } });
    return {
      ...b,
      audience: await previewAudience(
        b.accountId,
        b.audienceFilter as Remote,
        b.template as Remote | undefined,
      ),
    };
  }
  if (operation === "activate_automation") {
    if (v.kind === "comment") {
      const rule = await db().commentAutomation.findUniqueOrThrow({
        where: { id: v.id },
      });
      return {
        ...rule,
        ...(rule.followUp && rule.sequenceId
          ? {
              followUpSequence: await db().sequence.findUnique({
                where: { id: rule.sequenceId },
                include: { steps: { orderBy: { order: "asc" } } },
              }),
            }
          : {}),
      };
    }
    return v.kind === "welcome"
      ? db().welcomeRule.findUniqueOrThrow({ where: { id: v.id } })
      : db().sequence.findUniqueOrThrow({
          where: { id: v.id },
          include: { steps: { orderBy: { order: "asc" } } },
        });
  }
  if (operation === "delete_profile")
    return db().profile.findUniqueOrThrow({ where: { id: v.id } });
  if (operation === "delete_media") {
    const m = await db().media.findUniqueOrThrow({ where: { id: v.id } });
    return { id: m.id, mime: m.mime, size: Number(m.size) };
  }
  return v;
}
export async function previewAction(operation: string, input: unknown) {
  const schema = schemas[operation];
  if (!schema) throw new DomainError("UNKNOWN_OPERATION");
  const v = schema.parse(input) as Remote;
  if (["create_campaign", "create_ad_set", "create_ad"].includes(operation))
    v.type =
      operation === "create_campaign"
        ? "campaign"
        : operation === "create_ad_set"
          ? "adset"
          : "ad";
  const state = serializable(await snapshot(operation, v));
  if (operation === "activate_automation") {
    const account = await getAccount(state.accountId);
    if (
      !["INSTAGRAM", "FACEBOOK", "WHATSAPP", "TELEGRAM"].includes(
        account.platform,
      )
    )
      throw new DomainError("MESSAGING_UNSUPPORTED");
    if (v.kind === "sequence" && !state.steps?.length)
      throw new DomainError("SEQUENCE_STEPS_REQUIRED");
  }
  const data = { input: v, snapshot: state };
  const approval = await db().actionApproval.create({
    data: {
      operation,
      payload: data,
      digest: digest(data),
      expiresAt: new Date(Date.now() + 10 * 60000),
    },
  });
  return {
    requiresConfirmation: true,
    approvalId: approval.id,
    operation,
    summary: state,
    input: v,
    expiresAt: approval.expiresAt,
    reviewUrl: `/review/${approval.id}`,
  };
}
export async function confirmAction(approvalId: string) {
  const approval = await db().actionApproval.findUniqueOrThrow({
    where: { id: approvalId },
  });
  const data = approval.payload as Remote;
  if (approval.consumedAt || approval.expiresAt < new Date())
    throw new DomainError("APPROVAL_EXPIRED");
  if (
    digest(data) !== approval.digest ||
    digest(await snapshot(approval.operation, data.input)) !==
      digest(data.snapshot)
  )
    throw new DomainError(
      "ACTION_CHANGED",
      "Le contenu a changé. Demandez un nouvel aperçu.",
    );
  const claimed = await db().actionApproval.updateMany({
    where: { id: approvalId, consumedAt: null, expiresAt: { gt: new Date() } },
    data: { consumedAt: new Date() },
  });
  if (!claimed.count) throw new DomainError("APPROVAL_ALREADY_USED");
  const v = data.input as Remote;
  const op = approval.operation;
  if (op === "enroll_in_sequence") return enroll(v.sequenceId, v.contactId);
  if (op === "publish_post")
    return schedulePost(
      v.id,
      v.scheduledFor ?? new Date().toISOString(),
      data.snapshot.revision,
    );
  if (op === "delete_post")
    return db().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Post" WHERE id=${v.id} FOR UPDATE`;
      const p = await tx.post.findUniqueOrThrow({
        where: { id: v.id },
        include: { targets: true },
      });
      if (
        p.targets.some((t) =>
          ["PUBLISHING", "PUBLISHED", "UPLOADED"].includes(t.status),
        )
      )
        throw new DomainError("POST_LOCKED");
      return tx.post.delete({ where: { id: v.id } });
    });
  if (op === "unpublish_post") {
    const p = await getPost(v.id);
    const locked = await db().post.updateMany({
      where: {
        id: p.id,
        revision: data.snapshot.revision,
        status: { not: "PUBLISHING" },
      },
      data: {
        approvedAt: null,
        scheduledFor: null,
        revision: { increment: 1 },
      },
    });
    if (!locked.count) throw new DomainError("POST_CHANGED");
    try {
      for (const t of p.targets) {
        if (t.status !== "PUBLISHED" || !t.externalPostId) continue;
        const a = await getAdapter(t.accountId);
        if (!a.unpublish) throw new DomainError("UNSUPPORTED");
        await a.unpublish(
          t.externalPostId,
          (t.platformOptions as Remote)._checkpoint,
        );
        await db().postTarget.update({
          where: { id: t.id },
          data: {
            status: "DRAFT",
            externalPostId: null,
            liveUrl: null,
            publishedAt: null,
            startedAt: null,
            attempts: 0,
            error: null,
            platformOptions: Object.fromEntries(
              Object.entries(t.platformOptions as Remote).filter(
                ([key]) => !key.startsWith("_"),
              ),
            ),
          },
        });
      }
    } finally {
      await aggregatePost(p.id);
    }
    return getPost(p.id);
  }
  if (op === "send_message")
    return sendToConversation(v.conversationId, v.text, v.template);
  if (op === "delete_media") {
    await deleteMedia(v.id);
    return { deleted: true };
  }
  if (op === "delete_profile") {
    const profile = await db().profile.findUniqueOrThrow({
      where: { id: v.id },
    });
    if (profile.isDefault) throw new DomainError("DEFAULT_PROFILE_REQUIRED");
    return db().profile.delete({ where: { id: v.id } });
  }
  if (["reply_to_engagement", "hide_comment", "delete_comment"].includes(op)) {
    const e = await db().engagement.findUniqueOrThrow({ where: { id: v.id } });
    const a = await getAdapter(e.accountId);
    if (op === "reply_to_engagement") {
      if (!a.replyComment) throw new DomainError("UNSUPPORTED");
      await a.replyComment(e.externalId, v.text);
    } else {
      if (!a.moderate) throw new DomainError("UNSUPPORTED");
      await a.moderate(e.externalId, op === "hide_comment" ? "hide" : "delete");
    }
    return db().engagement.update({
      where: { id: v.id },
      data: {
        handled: true,
        ...(op === "hide_comment" ? { hidden: true } : {}),
      },
    });
  }
  if (op === "activate_automation") {
    const update = { status: "ACTIVE", approvedAt: new Date() };
    if (v.kind === "comment")
      return db().$transaction(async (tx) => {
        const rule = await tx.commentAutomation.update({
          where: { id: v.id },
          data: update,
        });
        if (rule.followUp && rule.sequenceId)
          await tx.sequence.update({
            where: { id: rule.sequenceId },
            data: update,
          });
        return rule;
      });
    if (v.kind === "welcome")
      return db().welcomeRule.update({ where: { id: v.id }, data: update });
    return db().sequence.update({ where: { id: v.id }, data: update });
  }
  if (op === "send_broadcast") {
    // Ne jamais recalculer les destinataires après la validation de l’aperçu.
    const audience = data.snapshot.audience;
    await db().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Broadcast" WHERE id=${v.id} FOR UPDATE`;
      const b = await tx.broadcast.findUniqueOrThrow({ where: { id: v.id } });
      if (b.status !== "DRAFT")
        throw new DomainError("BROADCAST_ALREADY_QUEUED");
      if (digest({ ...b, audience }) !== digest(data.snapshot))
        throw new DomainError("ACTION_CHANGED");
      await tx.broadcastRecipient.createMany({
        data: audience.included.map((c: Remote) => ({
          broadcastId: b.id,
          contactId: c.contactId,
        })),
        skipDuplicates: true,
      });
      await tx.broadcast.update({
        where: { id: b.id },
        data: { status: "QUEUED", approvedAt: new Date() },
      });
    });
    return audience;
  }
  if (["create_campaign", "create_ad_set", "create_ad"].includes(op))
    return createAdEntity(v);
  if (["update_campaign", "update_ad_set", "update_ad"].includes(op))
    return updateAdEntity(v.accountId, v.externalId, v.data);
  if (op === "boost_post") {
    const adset = await createAdEntity({
      accountId: v.accountId,
      adAccountId: v.adAccountId,
      type: "adset",
      name: v.name,
      data: {
        campaign_id: v.campaignId,
        daily_budget: v.dailyBudget,
        billing_event: "IMPRESSIONS",
        optimization_goal: "POST_ENGAGEMENT",
        targeting: v.targeting,
        promoted_object: {
          page_id: (await getAccount(v.accountId)).externalId,
        },
      },
    });
    const { credentials: c } = await credentials(v.accountId);
    const creative = await graph(
      `${v.adAccountId.startsWith("act_") ? v.adAccountId : `act_${v.adAccountId}`}/adcreatives`,
      c.token,
      { name: v.name, object_story_id: v.postId },
    );
    return createAdEntity({
      accountId: v.accountId,
      adAccountId: v.adAccountId,
      type: "ad",
      name: v.name,
      data: {
        adset_id: adset.externalId,
        creative: { creative_id: creative.id },
      },
    });
  }
  throw new DomainError("UNKNOWN_OPERATION");
}
const ruleSchema = z.object({
  accountId: id,
  postScope: z.string().nullable().optional(),
  keywords: z.array(z.string().min(1)).min(1),
  dmMessage: text,
  buttonUrl: z.string().url().optional(),
  publicReply: z.string().optional(),
  followUp: z.string().optional(),
  sequenceId: z.string().optional(),
});
const sequenceSchema = z.object({
  accountId: id,
  name: text,
  trigger: z.enum(["MANUAL", "COMMENT", "NEW_DM"]).default("MANUAL"),
  steps: z
    .array(
      z.object({
        delayMinutes: z.number().int().min(0).max(525600),
        message: text,
        template: z.record(z.string(), z.json()).optional(),
      }),
    )
    .min(1)
    .max(50),
});
/** Contrats publiés par MCP : les paramètres métier restent visibles et validables. */
export function toolInputSchema(name: string): z.ZodType {
  if (schemas[name]) return schemas[name];
  if (name === "create_post") return postSchema;
  if (name === "update_post") return postSchema.safeExtend({ id });
  if (name === "connect_telegram")
    return z.object({ token: text, chatId: id, profileId: id.optional() });
  if (name === "connect_bluesky")
    return z.object({
      identifier: id,
      password: text,
      profileId: id.optional(),
    });
  if (name === "connect_whatsapp")
    return z.object({
      phoneId: id,
      token: text,
      businessId: id,
      profileId: id.optional(),
    });
  if (name === "get_connect_url")
    return z.object({ platform: platformSchema, profileId: id.optional(), accessLevel: z.enum(["basic", "publish", "full"]).default("publish") });
  if (name === "create_sequence") return sequenceSchema;
  if (name === "update_sequence") return sequenceSchema.extend({ id });
  if (name === "create_comment_automation") return ruleSchema;
  if (name === "update_comment_automation") return ruleSchema.extend({ id });
  if (["create_welcome_rule", "update_welcome_rule"].includes(name))
    return z.object({
      accountId: id,
      message: text,
      qualifyingQuestion: z.string().optional(),
    });
  if (["create_profile", "update_profile"].includes(name))
    return z.object({
      name: text,
      color: z.string().optional(),
      ...(name === "update_profile" ? { id } : {}),
    });
  if (name === "confirm_action")
    return z.object({ approvalId: id, confirmation: z.literal("CONFIRMER") });
  if (name === "pause_automation")
    return z.object({ kind: z.enum(["comment", "welcome", "sequence"]), id });
  if (name === "create_broadcast")
    return z.object({
      accountId: id,
      message: text,
      audienceFilter: z.record(z.string(), z.json()).optional(),
      template: z.record(z.string(), z.json()).optional(),
      scheduledFor: z.string().datetime({ offset: true }).optional(),
    });
  if (name === "preview_broadcast_audience")
    return z.object({
      accountId: id,
      filter: z
        .object({
          tag: z.string().optional(),
          lastDays: z.number().int().positive().optional(),
        })
        .optional(),
      template: z.record(z.string(), z.json()).optional(),
    });
  if (name === "update_polling_config")
    return z.object({
      platform: platformSchema,
      task: z.enum(Object.keys(pollingDefaults) as [string, ...string[]]),
      intervalMinutes: z.number().int().positive(),
      enabled: z.boolean(),
    });
  if (name === "upload_media") return z.object({ source: text });
  if (name === "search") return z.object({ query: text });
  if (name === "list_messages")
    return z.object({ conversationId: id, limit: z.number().int().optional() });
  if (name === "get_sequence_enrollments") return z.object({ id });
  if (
    [
      "get_ad_account",
      "list_campaigns",
      "list_ad_sets",
      "list_ads",
      "get_ads_insights",
    ].includes(name)
  )
    return z.object({ accountId: id, adAccountId: id });
  if (
    [
      "sync_analytics",
      "sync_engagement",
      "sync_conversations",
      "get_publish_options",
      "list_whatsapp_templates",
    ].includes(name)
  )
    return z.object({
      accountId: id,
      task: z
        .enum([
          "discover",
          "metrics_48h",
          "metrics_30d",
          "metrics_old",
          "followers",
          "comments",
          "dms",
        ])
        .optional(),
    });
  return z.object({
    id: id.optional(),
    accountId: id.optional(),
    days: z.number().int().min(1).max(365).optional(),
    limit: z.number().int().min(1).max(500).optional(),
    status: z.string().optional(),
    handled: z.boolean().optional(),
    unread: z.boolean().optional(),
    automationId: id.optional(),
  });
}
export const readTools = [
  "whoami",
  "search",
  "fetch",
  "list_profiles",
  "list_accounts",
  "get_account",
  "get_publish_options",
  "list_posts",
  "get_post",
  "list_media",
  "list_conversations",
  "get_conversation",
  "list_messages",
  "list_engagement",
  "get_engagement_summary",
  "get_analytics_summary",
  "get_top_posts",
  "get_analytics_timeseries",
  "get_best_times_to_post",
  "get_follower_stats",
  "get_analytics_by_account",
  "list_comment_automations",
  "get_comment_automation_runs",
  "list_welcome_rules",
  "list_broadcasts",
  "get_broadcast_recipients",
  "list_sequences",
  "get_sequence_enrollments",
  "get_polling_config",
  "get_health",
  "get_ad_account",
  "list_campaigns",
  "list_ad_sets",
  "list_ads",
  "get_ads_insights",
  "list_whatsapp_templates",
];
export async function runTool(name: string, input: unknown = {}): Promise<any> {
  if (name === "send_dm") name = "send_message";
  const v = z.record(z.string(), z.any()).parse(input);
  const limit = Math.min(500, Math.max(1, Number(v.limit) || 100));
  if (schemas[name]) return previewAction(name, v);
  if (name === "confirm_action")
    return confirmAction(
      z
        .object({ approvalId: id, confirmation: z.literal("CONFIRMER") })
        .parse(v).approvalId,
    );
  if (name === "whoami")
    return {
      name: "SocialPlug",
      mode: "personal",
      platforms,
      timezone: (await db().setting.findUnique({ where: { key: "timezone" } }))
        ?.value,
    };
  if (name === "get_health") return getHealth();
  if (name === "list_accounts") return listAccounts();
  if (name === "get_account") return getAccount(id.parse(v.id));
  if (name === "connect_telegram") return connectTelegram(v);
  if (name === "connect_bluesky") return connectBluesky(v);
  if (name === "connect_whatsapp") return connectWhatsapp(v);
  if (name === "disconnect_account") {
    await disconnectAccount(id.parse(v.id));
    return { disconnected: true };
  }
  if (name === "get_connect_url") return getConnectUrl(v.platform, v.profileId, v.accessLevel);
  if (name === "list_profiles")
    return db().profile.findMany({ orderBy: { createdAt: "asc" } });
  if (name === "create_profile" || name === "update_profile") {
    const p = z
      .object({
        name: text,
        color: z
          .string()
          .regex(/^#[a-fA-F0-9]{6}$/)
          .default("#0866ff"),
      })
      .parse(v);
    return name === "create_profile"
      ? db().profile.create({ data: p })
      : db().profile.update({ where: { id: id.parse(v.id) }, data: p });
  }
  if (name === "get_publish_options") {
    const a = await getAdapter(id.parse(v.accountId));
    return { platform: a.platform, capabilities: a.capabilities };
  }
  if (name === "list_posts")
    return db().post.findMany({
      where: {
        ...(v.accountId
          ? { targets: { some: { accountId: String(v.accountId) } } }
          : {}),
        ...(v.status
          ? {
              status: z
                .enum([
                  "DRAFT",
                  "SCHEDULED",
                  "PUBLISHING",
                  "PUBLISHED",
                  "UPLOADED",
                  "PARTIAL",
                  "FAILED",
                  "MISSED",
                ])
                .parse(v.status),
            }
          : {}),
      },
      include: {
        targets: {
          include: { account: { select: { username: true, platform: true } } },
        },
        profile: true,
      },
      take: limit,
      orderBy: { scheduledFor: "asc" },
    });
  if (name === "get_post") return getPost(id.parse(v.id));
  if (name === "create_post" || name === "update_post")
    return savePost(v, name === "update_post" ? id.parse(v.id) : undefined);
  if (name === "upload_media") return uploadMedia(z.string().parse(v.source));
  if (name === "list_media")
    return db().media.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        mime: true,
        size: true,
        width: true,
        height: true,
        duration: true,
        createdAt: true,
        archivedAt: true,
      },
    });
  if (name === "list_conversations")
    return db().conversation.findMany({
      where: {
        ...(v.accountId ? { accountId: String(v.accountId) } : {}),
        ...(v.unread ? { unread: { gt: 0 } } : {}),
      },
      include: {
        contact: true,
        account: { select: { username: true, platform: true } },
      },
      take: limit,
      orderBy: { lastMessageAt: "desc" },
    });
  if (name === "get_conversation") {
    const conversation = await db().conversation.findUniqueOrThrow({
      where: { id: id.parse(v.id) },
      include: {
        contact: true,
        messages: { orderBy: { sentAt: "desc" }, take: 200 },
        account: { select: { platform: true, username: true } },
      },
    });
    return { ...conversation, messages: conversation.messages.reverse() };
  }
  if (name === "mark_conversation_read")
    return db().conversation.update({
      where: { id: id.parse(v.id) },
      data: { unread: 0 },
    });
  if (name === "list_messages")
    return db().message.findMany({
      where: { conversationId: id.parse(v.conversationId) },
      take: limit,
      orderBy: { sentAt: "desc" },
    });
  if (name === "list_engagement")
    return db().engagement.findMany({
      where: {
        ...(v.accountId ? { accountId: String(v.accountId) } : {}),
        ...(v.handled === undefined ? {} : { handled: Boolean(v.handled) }),
      },
      include: {
        account: { select: { username: true, platform: true } },
        post: true,
      },
      take: limit,
      orderBy: { createdAt: "desc" },
    });
  if (name === "get_engagement_summary")
    return {
      unhandled: await db().engagement.count({ where: { handled: false } }),
      total: await db().engagement.count(),
    };
  if (name === "mark_engagement_handled")
    return db().engagement.update({
      where: { id: id.parse(v.id) },
      data: { handled: true },
    });
  if (
    name.startsWith("get_analytics") ||
    ["get_top_posts", "get_best_times_to_post", "get_follower_stats"].includes(
      name,
    )
  ) {
    const result = await analyticsSummary(
      z
        .number()
        .int()
        .min(1)
        .max(365)
        .parse(v.days ?? 30),
      v.accountId,
    );
    return name === "get_top_posts"
      ? result.top
      : name === "get_analytics_timeseries"
        ? result.timeseries
        : name === "get_best_times_to_post"
          ? result.bestTimes
          : name === "get_follower_stats"
            ? result.followers
            : name === "get_analytics_by_account"
              ? result.byAccount
              : result;
  }
  if (
    ["sync_analytics", "sync_engagement", "sync_conversations"].includes(name)
  )
    return syncAccount(
      id.parse(v.accountId),
      name === "sync_engagement"
        ? "comments"
        : name === "sync_conversations"
          ? "dms"
          : (v.task ?? "discover"),
    );
  if (name === "list_comment_automations")
    return db().commentAutomation.findMany({ take: limit });
  if (
    name === "create_comment_automation" ||
    name === "update_comment_automation"
  ) {
    const data = ruleSchema.parse(v);
    const a = await getAccount(data.accountId);
    if (!["INSTAGRAM", "FACEBOOK"].includes(a.platform))
      throw new DomainError("META_REQUIRED");
    return db().$transaction(async (tx) => {
      if (name === "update_comment_automation") {
        const previous = await tx.commentAutomation.findUniqueOrThrow({
          where: { id: id.parse(v.id) },
        });
        if (previous.followUp && previous.sequenceId)
          await tx.sequence.updateMany({
            where: { id: previous.sequenceId },
            data: { status: "PAUSED", approvedAt: null },
          });
      }
      if (data.sequenceId) {
        const sequence = await tx.sequence.findUniqueOrThrow({
          where: { id: data.sequenceId },
        });
        if (sequence.accountId !== data.accountId)
          throw new DomainError("INVALID_SEQUENCE_ACCOUNT");
      }
      if (data.followUp && !data.sequenceId) {
        const sequence = await tx.sequence.create({
          data: {
            accountId: data.accountId,
            name: "Relance de commentaire",
            trigger: "COMMENT",
            steps: {
              create: { order: 0, delayMinutes: 60, message: data.followUp },
            },
          },
        });
        data.sequenceId = sequence.id;
      }
      return name === "create_comment_automation"
        ? tx.commentAutomation.create({ data })
        : tx.commentAutomation.update({
            where: { id: id.parse(v.id) },
            data: { ...data, status: "PAUSED", approvedAt: null },
          });
    });
  }
  if (name === "delete_comment_automation")
    return db().$transaction(async (tx) => {
      const rule = await tx.commentAutomation.findUniqueOrThrow({
        where: { id: id.parse(v.id) },
      });
      if (rule.followUp && rule.sequenceId)
        await tx.sequence.updateMany({
          where: { id: rule.sequenceId },
          data: { status: "PAUSED", approvedAt: null },
        });
      return tx.commentAutomation.delete({ where: { id: rule.id } });
    });
  if (name === "get_comment_automation_runs")
    return db().automationRun.findMany({
      where: {
        ...(v.automationId ? { automationId: String(v.automationId) } : {}),
      },
      take: limit,
      orderBy: { at: "desc" },
    });
  if (name === "list_welcome_rules")
    return db().welcomeRule.findMany({ take: limit });
  if (name === "create_welcome_rule" || name === "update_welcome_rule") {
    const data = z
      .object({
        accountId: id,
        message: text,
        qualifyingQuestion: z.string().optional(),
      })
      .parse(v);
    return db().welcomeRule.upsert({
      where: { accountId: data.accountId },
      create: data,
      update: { ...data, status: "PAUSED", approvedAt: null },
    });
  }
  if (name === "pause_automation") {
    const p = z
      .object({ id, kind: z.enum(["comment", "welcome", "sequence"]) })
      .parse(v);
    const data = { status: "PAUSED", approvedAt: null };
    return p.kind === "comment"
      ? db().$transaction(async (tx) => {
          const rule = await tx.commentAutomation.update({
            where: { id: p.id },
            data,
          });
          if (rule.followUp && rule.sequenceId)
            await tx.sequence.updateMany({
              where: { id: rule.sequenceId },
              data,
            });
          return rule;
        })
      : p.kind === "welcome"
        ? db().welcomeRule.update({ where: { id: p.id }, data })
        : db().sequence.update({ where: { id: p.id }, data });
  }
  if (name === "preview_broadcast_audience")
    return previewAudience(id.parse(v.accountId), v.filter, v.template);
  if (name === "create_broadcast") {
    const b = z
      .object({
        accountId: id,
        message: text,
        audienceFilter: z.record(z.string(), z.json()).default({}),
        template: z.record(z.string(), z.json()).optional(),
        scheduledFor: z.string().datetime({ offset: true }).optional(),
      })
      .parse(v);
    return db().broadcast.create({
      data: {
        ...b,
        scheduledFor: b.scheduledFor ? new Date(b.scheduledFor) : undefined,
      },
    });
  }
  if (name === "list_broadcasts")
    return db().broadcast.findMany({
      include: { _count: { select: { recipients: true } } },
      take: limit,
      orderBy: { createdAt: "desc" },
    });
  if (name === "cancel_broadcast")
    return db().broadcast.update({
      where: { id: id.parse(v.id) },
      data: { status: "CANCELLED" },
    });
  if (name === "delete_broadcast") {
    const b = await db().broadcast.findUniqueOrThrow({
      where: { id: id.parse(v.id) },
    });
    if (b.status === "QUEUED") throw new DomainError("CANCEL_FIRST");
    return db().broadcast.delete({ where: { id: b.id } });
  }
  if (name === "get_broadcast_recipients")
    return db().broadcastRecipient.findMany({
      where: { broadcastId: id.parse(v.id) },
      include: { contact: true },
      take: limit,
    });
  if (name === "list_sequences")
    return db().sequence.findMany({
      include: {
        steps: { orderBy: { order: "asc" } },
        _count: { select: { enrollments: true } },
      },
      take: limit,
    });
  if (name === "create_sequence" || name === "update_sequence") {
    const s = sequenceSchema.parse(v);
    return db().$transaction(async (tx) => {
      const steps = {
        create: s.steps.map((step, order) => ({ ...step, order })),
      };
      if (name === "update_sequence") {
        const sequenceId = id.parse(v.id);
        const previous = await tx.sequence.findUniqueOrThrow({
          where: { id: sequenceId },
        });
        if (previous.accountId !== s.accountId)
          throw new DomainError("SEQUENCE_ACCOUNT_LOCKED");
        await tx.enrollment.updateMany({
          where: { sequenceId, status: { in: ["ACTIVE", "SENDING"] } },
          data: { status: "STOPPED_EDIT" },
        });
        await tx.sequenceStep.deleteMany({ where: { sequenceId } });
        return tx.sequence.update({
          where: { id: sequenceId },
          data: {
            name: s.name,
            trigger: s.trigger,
            status: "PAUSED",
            approvedAt: null,
            steps,
          },
        });
      }
      return tx.sequence.create({
        data: {
          accountId: s.accountId,
          name: s.name,
          trigger: s.trigger,
          steps,
        },
      });
    });
  }
  if (name === "delete_sequence")
    return db().sequence.delete({ where: { id: id.parse(v.id) } });
  if (name === "enroll_in_sequence")
    return enroll(id.parse(v.sequenceId), id.parse(v.contactId));
  if (name === "get_sequence_enrollments")
    return db().enrollment.findMany({
      where: { sequenceId: id.parse(v.id) },
      include: { contact: true },
      take: limit,
    });
  if (name === "get_polling_config")
    return db().pollingConfig.findMany({
      orderBy: [{ platform: "asc" }, { task: "asc" }],
    });
  if (name === "update_polling_config") {
    const p = z
      .object({
        platform: platformSchema,
        task: z.enum(Object.keys(pollingDefaults) as [string, ...string[]]),
        intervalMinutes: z.number().int().min(1).max(525600),
        enabled: z.boolean(),
      })
      .parse(v);
    if (p.platform === "WHATSAPP") throw new DomainError("WEBHOOK_ONLY");
    const a = await db().account.findFirst({
      where: { platform: p.platform, status: "CONNECTED" },
    });
    if (p.enabled) {
      if (!a) throw new DomainError("CONNECTED_ACCOUNT_REQUIRED");
      const adapter = await getAdapter(a.id);
      if (
        (p.task === "discover" && !adapter.discover) ||
        (p.task === "followers" && !adapter.followers) ||
        (p.task === "comments" && !adapter.comments) ||
        (p.task === "dms" &&
          !adapter.conversations &&
          p.platform !== "TELEGRAM") ||
        (p.task.startsWith("metrics") && !adapter.metrics)
      )
        throw new DomainError("UNSUPPORTED");
    }
    return db().pollingConfig.update({
      where: { platform_task: { platform: p.platform, task: p.task } },
      data: {
        intervalMinutes: p.intervalMinutes,
        enabled: p.enabled,
        nextSyncAt: new Date(),
      },
    });
  }
  if (
    [
      "get_ad_account",
      "list_campaigns",
      "list_ad_sets",
      "list_ads",
      "get_ads_insights",
    ].includes(name)
  )
    return adsRead(
      id.parse(v.accountId),
      id.parse(v.adAccountId),
      {
        get_ad_account: "account",
        list_campaigns: "campaigns",
        list_ad_sets: "adsets",
        list_ads: "ads",
        get_ads_insights: "insights",
      }[name],
    );
  if (name === "list_whatsapp_templates") {
    const { account, credentials: c } = await credentials(
      id.parse(v.accountId),
    );
    if (account.platform !== "WHATSAPP")
      throw new DomainError("WHATSAPP_REQUIRED");
    return graph(
      `${(account.meta as Remote).businessId}/message_templates?fields=name,status,language,components&limit=100`,
      c.token,
    );
  }
  if (name === "search") {
    const query = text.parse(v.query);
    return {
      posts: await db().post.findMany({
        where: { text: { contains: query, mode: "insensitive" } },
        take: 20,
      }),
      contacts: await db().contact.findMany({
        where: { name: { contains: query, mode: "insensitive" } },
        take: 20,
      }),
    };
  }
  if (name === "fetch") return getPost(id.parse(v.id));
  throw new DomainError("UNKNOWN_TOOL");
}
export const publicTools = Object.keys(schemas);
