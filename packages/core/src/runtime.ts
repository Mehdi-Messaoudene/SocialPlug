import { PgBoss } from "pg-boss";
import { getDb } from "../../db/src/index";
import { publishTarget, aggregatePost } from "./posts";
import { syncAccount } from "./analytics";
import { processInboundEvents, pollTelegram } from "./events";
import {
  runCommentAutomations,
  runWelcomeRules,
  runSequences,
  runBroadcasts,
} from "./automations";
import { DomainError } from "./domain";
import { notify, backupDatabase } from "./windows";
import { archivePostMedia } from "./media";
import { maintainAccountConnections } from "./account-maintenance";
/** Appelé avant d'ouvrir les consommateurs : une interruption ne vaut pas un échec certain du fournisseur. */
export async function recoverInterruptedWork() {
  const db = getDb();
  const interrupted = await db.postTarget.findMany({
    where: { status: "PUBLISHING" },
    include: { account: { select: { platform: true } } },
  });
  for (const target of interrupted) {
    const checkpoint = (target.platformOptions as Record<string, any>)
      ._checkpoint;
    const resumable =
      target.account.platform === "YOUTUBE" &&
      (checkpoint?.session || checkpoint?.videoId);
    await db.postTarget.updateMany({
      where: { id: target.id, status: "PUBLISHING" },
      data: {
        status: "FAILED",
        error: resumable ? "RESUMABLE_UPLOAD_RETRY" : "DELIVERY_UNKNOWN",
      },
    });
  }
  for (const id of new Set(interrupted.map((t) => t.postId)))
    await aggregatePost(id);
  await db.enrollment.updateMany({
    where: { status: "SENDING" },
    data: { status: "FAILED_REVIEW" },
  });
  await db.broadcastRecipient.updateMany({
    where: { status: "SENDING" },
    data: { status: "FAILED_REVIEW", error: "DELIVERY_UNKNOWN" },
  });
  await db.automationRun.updateMany({
    where: { result: { in: ["SENDING", "DM_SENT"] } },
    data: { result: "FAILED_REVIEW", error: "DELIVERY_UNKNOWN" },
  });
  return { publications: interrupted.length };
}
export async function reconcileJobs(boss: PgBoss) {
  const db = getDb();
  const targets = await db.postTarget.findMany({
    where: {
      OR: [
        { status: "SCHEDULED" },
        {
          status: "FAILED",
          error: { in: ["RATE_LIMITED", "RESUMABLE_UPLOAD_RETRY"] },
          attempts: { lt: 4 },
        },
      ],
      post: { approvedAt: { not: null }, scheduledFor: { not: null } },
    },
    include: { post: true },
    orderBy: { post: { scheduledFor: "asc" } },
    take: 500,
  });
  for (const t of targets) {
    const singletonKey = `${t.id}:${t.post.revision}`;
    // A time slot only throttles inserts; a future post may wait for weeks.
    // Preserve queued/retrying jobs, including their backoff, until they finish.
    const queued = await boss.findJobs("publish-target", {
      key: singletonKey,
      queued: true,
      limit: 1,
    });
    if (!queued.length)
      await boss.upsert(
        "publish-target",
        { targetId: t.id, revision: t.post.revision },
        {
          startAfter: t.post.scheduledFor!,
          singletonKey,
          retryLimit: 3,
          retryBackoff: true,
          retryDelay: 60,
        },
      );
    if (
      t.post.scheduledFor!.getTime() < Date.now() - 60_000 &&
      !t.post.delayNotifiedAt
    ) {
      const claimed = await db.post.updateMany({
        where: { id: t.postId, delayNotifiedAt: null },
        data: { delayNotifiedAt: new Date() },
      });
      if (claimed.count)
        await notify(
          "PUBLICATION_DELAYED",
          `Publication en retard : reprise automatique (${Math.floor((Date.now() - t.post.scheduledFor!.getTime()) / 60000)} min).`,
        );
    }
  }
}
export async function pollDueAccounts() {
  const db = getDb();
  for (const cfg of await db.pollingConfig.findMany({
    where: {
      enabled: true,
      OR: [{ nextSyncAt: null }, { nextSyncAt: { lte: new Date() } }],
    },
  })) {
    const claimed = await db.pollingConfig.updateMany({
      where: { id: cfg.id, nextSyncAt: cfg.nextSyncAt, enabled: true },
      data: { nextSyncAt: new Date(Date.now() + cfg.intervalMinutes * 60_000) },
    });
    if (!claimed.count) continue;
    try {
      for (const a of await db.account.findMany({
        where: { platform: cfg.platform, status: "CONNECTED" },
      })) {
        if (cfg.platform === "TELEGRAM" && cfg.task === "dms")
          await pollTelegram(a.id);
        else await syncAccount(a.id, cfg.task);
      }
      await db.pollingConfig.update({
        where: { id: cfg.id },
        data: { lastSyncAt: new Date() },
      });
    } catch (error) {
      await notify(
        "SYNC_FAILED",
        `Synchronisation ${cfg.platform}/${cfg.task} : ${error instanceof DomainError ? error.code : "INTERNAL_ERROR"}.`,
      );
    }
  }
}
export async function registerWorkers(boss: PgBoss) {
  for (const queue of [
    "publish-target",
    "system-maintenance",
    "workflow-tick",
    "database-backup",
  ])
    await boss.createQueue(queue);
  await boss.work<{ targetId: string; revision: number }>(
    "publish-target",
    async (jobs) => {
      for (const job of jobs)
        await publishTarget(job.data.targetId, job.data.revision);
    },
  );
  await boss.work("system-maintenance", async () => {
    const db = getDb();
    await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await db.oAuthState.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    await db.actionApproval.deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - 7 * 86400_000) } },
    });
  });
  await boss.work("workflow-tick", async () => {
    await maintainAccountConnections();
    await processInboundEvents();
    await pollDueAccounts();
    await runCommentAutomations();
    await runWelcomeRules();
    await runSequences();
    await runBroadcasts();
    const posts = await getDb().post.findMany({
      where: {
        status: { in: ["PUBLISHED", "UPLOADED"] },
        media: { some: { media: { storagePath: { not: null } } } },
      },
      select: { id: true },
      take: 20,
    });
    for (const post of posts) {
      try {
        await archivePostMedia(post.id);
      } catch {
        await notify(
          "MEDIA_CLEANUP_FAILED",
          "Publication terminée ; nettoyage du média cloud à retenter.",
        );
      }
    }
  });
  await boss.work("database-backup", async () => backupDatabase());
  await boss.schedule("system-maintenance", "0 * * * *");
  await boss.schedule(
    "database-backup",
    "0 3 * * 0",
    {},
    { tz: "Africa/Algiers" },
  );
}
