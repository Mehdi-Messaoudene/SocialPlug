import { z } from "zod";
import type { Prisma } from "../../db/generated/client";
import { getDb } from "../../db/src/index";
import { DomainError, jsonObject } from "./domain";
import { getAdapter } from "./accounts";
import { publicMedia, archivePostMedia } from "./media";
import { RemoteError } from "./domain";
const db = () => getDb();
export const postSchema = z
  .object({
    profileId: z.string().default("default"),
    text: z.string().max(60000),
    proposedFor: z.string().datetime({ offset: true }).optional(),
    accountIds: z.array(z.string()).max(30).default([]),
    mediaIds: z.array(z.string()).max(20).default([]),
    timezone: z
      .string()
      .default("Africa/Algiers")
      .refine((v) => {
        try {
          new Intl.DateTimeFormat("fr", { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }),
    options: z.record(z.string(), jsonObject).default({}),
  })
  .refine(
    (v) => Boolean(v.text.trim() || v.mediaIds.length),
    "Ajoutez du texte ou un média.",
  );
export const getPost = (id: string) =>
  db().post.findUniqueOrThrow({
    where: { id },
    include: {
      targets: {
        include: {
          account: { select: { id: true, username: true, platform: true } },
        },
      },
      media: { include: { media: true }, orderBy: { order: "asc" } },
    },
  });
export async function savePost(
  input: unknown,
  id?: string,
  transaction?: Prisma.TransactionClient,
) {
  const client = transaction ?? db();
  const v = postSchema.parse(input);
  if (
    Object.values(v.options).some((o) =>
      Object.keys(o).some((k) => k.startsWith("_")),
    )
  )
    throw new DomainError("INVALID_OPTIONS");
  const accountIds = [...new Set(v.accountIds)];
  const mediaIds = [...new Set(v.mediaIds)];
  if (
    (await client.account.count({
      where: { id: { in: accountIds }, profileId: v.profileId },
    })) !== accountIds.length
  )
    throw new DomainError("INVALID_ACCOUNTS");
  if (
    (await client.media.count({ where: { id: { in: mediaIds } } })) !==
    mediaIds.length
  )
    throw new DomainError("INVALID_MEDIA");
  const persist = async (tx: Prisma.TransactionClient) => {
    if (id) {
      await tx.$queryRaw`SELECT id FROM "Post" WHERE id=${id} FOR UPDATE`;
      const p = await tx.post.findUniqueOrThrow({
        where: { id },
        include: { targets: true },
      });
      if (
        p.targets.some((t) =>
          ["PUBLISHED", "UPLOADED", "PUBLISHING"].includes(t.status),
        )
      )
        throw new DomainError("POST_LOCKED");
      const count = await tx.post.updateMany({
        where: { id, revision: p.revision, status: { not: "PUBLISHING" } },
        data: {
          status: "DRAFT",
          approvedAt: null,
          scheduledFor: null,
          revision: { increment: 1 },
        },
      });
      if (count.count !== 1) throw new DomainError("POST_CHANGED");
      await tx.postTarget.deleteMany({ where: { postId: id } });
      await tx.postMedia.deleteMany({ where: { postId: id } });
    }
    const children = {
      targets: {
        create: accountIds.map((accountId) => ({
          accountId,
          platformOptions: v.options[accountId] ?? {},
        })),
      },
      media: { create: mediaIds.map((mediaId, order) => ({ mediaId, order })) },
    };
    return tx.post.upsert({
      where: { id: id ?? "__new__" },
      create: {
        profileId: v.profileId,
        text: v.text,
        timezone: v.timezone,
        scheduledFor: v.proposedFor ? new Date(v.proposedFor) : null,
        ...children,
      },
      update: {
        profileId: v.profileId,
        text: v.text,
        timezone: v.timezone,
        scheduledFor: v.proposedFor ? new Date(v.proposedFor) : null,
        ...children,
      },
    });
  };
  return transaction ? persist(transaction) : db().$transaction(persist);
}
export async function schedulePost(
  id: string,
  scheduledFor: string,
  revision: number,
) {
  const when = new Date(scheduledFor);
  if (!Number.isFinite(when.getTime())) throw new DomainError("INVALID_DATE");
  await db().$transaction(async (tx) => {
    const p = await tx.post.findUniqueOrThrow({
      where: { id },
      include: { targets: { include: { account: true } } },
    });
    if (
      !p.targets.length ||
      p.targets.some((t) => t.account.status !== "CONNECTED")
    )
      throw new DomainError("CONNECTED_ACCOUNT_REQUIRED");
    if (p.targets.every((t) => ["PUBLISHED", "UPLOADED"].includes(t.status)))
      throw new DomainError(
        "POST_ALREADY_DELIVERED",
        "Cette publication est déjà délivrée. Créez un nouveau brouillon.",
      );
    if (
      p.revision !== revision ||
      p.targets.some((t) => t.status === "PUBLISHING")
    )
      throw new DomainError("POST_CHANGED");
    const changed = await tx.post.updateMany({
      where: { id, revision, status: { not: "PUBLISHING" } },
      data: {
        status: "SCHEDULED",
        scheduledFor: when,
        approvedAt: new Date(),
        revision: { increment: 1 },
        delayNotifiedAt: null,
      },
    });
    if (!changed.count) throw new DomainError("POST_CHANGED");
    await tx.postTarget.updateMany({
      where: { postId: id, status: { notIn: ["PUBLISHED", "UPLOADED"] } },
      data: { status: "SCHEDULED", error: null, startedAt: null, attempts: 0 },
    });
  });
  return getPost(id);
}
export async function aggregatePost(id: string) {
  const { all, status } = await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Post" WHERE id=${id} FOR UPDATE`;
    const targets = await tx.postTarget.findMany({ where: { postId: id } });
    const all =
      targets.length > 0 &&
      targets.every((t) => ["PUBLISHED", "UPLOADED"].includes(t.status));
    const status =
      !targets.length || targets.every((t) => t.status === "DRAFT")
        ? "DRAFT"
        : all
          ? targets.every((t) => t.status === "UPLOADED")
            ? "UPLOADED"
            : "PUBLISHED"
          : targets.some((t) => t.status === "PUBLISHING")
            ? "PUBLISHING"
            : targets.some((t) => t.status === "SCHEDULED")
              ? "SCHEDULED"
              : targets.some((t) =>
                    ["PUBLISHED", "UPLOADED"].includes(t.status),
                  )
                ? "PARTIAL"
                : "FAILED";
    await tx.post.update({ where: { id }, data: { status } });
    return { all, status };
  });
  if (all) {
    try {
      await archivePostMedia(id);
    } catch {
      const { notify } = await import("./windows");
      await notify(
        "MEDIA_CLEANUP_FAILED",
        "Publication terminée ; nettoyage du média cloud à retenter.",
      );
    }
  }
  return status;
}
/** Une cible déjà délivrée n’est jamais renvoyée ; revendication atomique avant l’appel. */
export async function publishTarget(targetId: string, revision: number) {
  const t = await db().$transaction(async (tx) => {
    const first = await tx.postTarget.findUnique({ where: { id: targetId } });
    if (!first) return null;
    await tx.$queryRaw`SELECT id FROM "Post" WHERE id=${first.postId} FOR UPDATE`;
    const current = await tx.postTarget.findUniqueOrThrow({
      where: { id: targetId },
      include: { post: true, account: true },
    });
    if (
      current.post.revision !== revision ||
      !current.post.approvedAt ||
      !current.post.scheduledFor ||
      current.post.scheduledFor > new Date() ||
      !["SCHEDULED", "FAILED"].includes(current.status) ||
      current.attempts >= 4 ||
      current.error === "DELIVERY_UNKNOWN"
    )
      return null;
    await tx.postTarget.update({
      where: { id: targetId },
      data: {
        status: "PUBLISHING",
        startedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
    await tx.post.update({
      where: { id: current.postId },
      data: { status: "PUBLISHING" },
    });
    return current;
  });
  if (!t) return;
  try {
    const adapter = await getAdapter(t.accountId);
    if (!adapter.capabilities.publish) throw new DomainError("UNSUPPORTED");
    const relations = await db().postMedia.findMany({
      where: { postId: t.postId },
      include: { media: true },
      orderBy: { order: "asc" },
    });
    const media = [];
    for (const { media: m } of relations)
      media.push({
        ...m,
        publicUrl: ["INSTAGRAM", "FACEBOOK", "THREADS"].includes(
          t.account.platform,
        )
          ? await publicMedia(m.id)
          : undefined,
      });
    const options = t.platformOptions as Record<string, any>;
    let thumbnail: { localPath: string; mime: string } | undefined;
    if (t.account.platform === "YOUTUBE" && options.thumbnailId) {
      const m = await db().media.findUniqueOrThrow({
        where: { id: String(options.thumbnailId) },
      });
      if (!m.mime.startsWith("image/") || m.size > 2n * 1024n * 1024n)
        throw new DomainError(
          "INVALID_THUMBNAIL",
          "Miniature YouTube : image de 2 Mo maximum.",
        );
      thumbnail = { localPath: m.localPath, mime: m.mime };
    }
    const result = await adapter.publish({
      targetId,
      text: options.text ?? t.post.text,
      media,
      options: { ...options, ...(thumbnail ? { _thumbnail: thumbnail } : {}) },
      checkpoint: options._checkpoint ?? {},
      saveCheckpoint: async (checkpoint) => {
        await db().postTarget.update({
          where: { id: targetId },
          data: { platformOptions: { ...options, _checkpoint: checkpoint } },
        });
      },
    });
    if (!result.externalId) throw new RemoteError(200, true);
    await db().postTarget.update({
      where: { id: targetId },
      data: {
        status: result.draftOnly ? "UPLOADED" : "PUBLISHED",
        externalPostId: result.externalId,
        liveUrl: result.liveUrl,
        publishedAt: new Date(),
        error: result.warnings?.join(",") ?? null,
      },
    });
  } catch (error) {
    const processing =
      error instanceof DomainError && error.code === "MEDIA_PROCESSING";
    const resumable = t.account.platform === "YOUTUBE";
    await db().postTarget.update({
      where: { id: targetId },
      data: {
        status: processing ? "SCHEDULED" : "FAILED",
        error: processing
          ? null
          : resumable && error instanceof RemoteError && error.ambiguous
            ? "RESUMABLE_UPLOAD_RETRY"
            : error instanceof RemoteError && error.ambiguous
              ? "DELIVERY_UNKNOWN"
              : error instanceof DomainError
                ? error.code
                : "INTERNAL_ERROR",
        ...(processing ? { attempts: { decrement: 1 } } : {}),
      },
    });
    // Storage runs before any provider call: nothing was published, so a pg-boss retry
    // is safe (typically the network is not up yet right after the PC wakes from sleep).
    const storageTransient =
      error instanceof DomainError &&
      ["STORAGE_UPLOAD_FAILED", "STORAGE_SIGN_FAILED"].includes(error.code);
    if (
      storageTransient ||
      (error instanceof RemoteError &&
        (error.status === 429 || (resumable && error.ambiguous)))
    )
      throw error;
  } finally {
    await aggregatePost(t.postId);
  }
}
