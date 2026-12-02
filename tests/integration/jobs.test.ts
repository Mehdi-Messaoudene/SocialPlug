import { afterAll, expect, it, vi } from "vitest";
import { PgBoss } from "pg-boss";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import {
  savePost,
  schedulePost,
  publishTarget,
} from "../../packages/core/src/posts";
import { reconcileJobs } from "../../packages/core/src/runtime";
const db = getDb();
let boss: PgBoss | undefined;
afterAll(async () => {
  if (boss) await boss.stop({ graceful: true });
  vi.unstubAllGlobals();
  await db.post.deleteMany({ where: { profileId: "fixture-jobs" } });
  await db.account.deleteMany({ where: { profileId: "fixture-jobs" } });
  await db.profile.deleteMany({ where: { id: "fixture-jobs" } });
  await db.$disconnect();
});
it("reconcile un post approuvé et en retard dans une vraie file pg-boss, puis le délivre une fois", async () => {
  const url = new URL(process.env.DATABASE_URL!);
  if (url.pathname !== "/socialplug_test")
    throw new Error("Base de test requise");
  await db.profile.upsert({
    where: { id: "fixture-jobs" },
    create: { id: "fixture-jobs", name: "File de recette" },
    update: {},
  });
  const account = await storeAccount(
    "TELEGRAM",
    "fixture-jobs",
    "fixture-job-chat",
    "Bot de recette",
    "fixture-token",
    undefined,
    undefined,
    { chatId: "fixture-job-chat" },
  );
  const post = await savePost({
    profileId: "fixture-jobs",
    text: "Post en retard (transport de recette)",
    accountIds: [account.id],
  });
  await schedulePost(
    post.id,
    new Date(Date.now() - 1000).toISOString(),
    post.revision,
  );
  const transport = vi
    .fn()
    .mockResolvedValue(
      Response.json({ ok: true, result: { message_id: 321 } }),
    );
  vi.stubGlobal("fetch", transport);
  boss = new PgBoss({ connectionString: url.toString() });
  boss.on("error", () => {});
  await boss.start();
  await boss.createQueue("publish-target");
  await boss.work<{ targetId: string; revision: number }>(
    "publish-target",
    { pollingIntervalSeconds: 0.5 },
    async (jobs) => {
      for (const job of jobs)
        await publishTarget(job.data.targetId, job.data.revision);
    },
  );
  await reconcileJobs(boss);
  await reconcileJobs(boss);
  await vi.waitFor(
    async () =>
      expect(
        (await db.post.findUniqueOrThrow({ where: { id: post.id } })).status,
      ).toBe("PUBLISHED"),
    { timeout: 10000, interval: 100 },
  );
  expect(transport).toHaveBeenCalledTimes(1);
});

it("conserve une seule tâche future au-delà de la fenêtre de throttle et après réconciliations concurrentes", async () => {
  const account = await db.account.findFirstOrThrow({
    where: { profileId: "fixture-jobs" },
  });
  const post = await savePost({
    profileId: "fixture-jobs",
    text: "Publication future de recette",
    accountIds: [account.id],
  });
  const when = new Date(Date.now() + 86400000).toISOString();
  const scheduled = await schedulePost(post.id, when, post.revision);
  const key = `${scheduled.targets[0]!.id}:${scheduled.revision}`;
  await Promise.all([reconcileJobs(boss!), reconcileJobs(boss!)]);
  let queued = await boss!.findJobs("publish-target", { key, queued: true });
  expect(queued).toHaveLength(1);
  const job = queued[0]!;
  // Move the fixture's old throttle slot out of the current window. The old
  // send(singletonSeconds:30) implementation would insert another future job.
  await db.$executeRaw`UPDATE pgboss.job SET singleton_on = now()-interval '2 minutes' WHERE name='publish-target' AND id=${job.id}::uuid`;
  await reconcileJobs(boss!);
  queued = await boss!.findJobs("publish-target", { key, queued: true });
  expect(queued).toHaveLength(1);
  expect(queued[0]!.id).toBe(job.id);
  expect(queued[0]!.startAfter.toISOString()).toBe(when);
  // A finished/cancelled attempt must not prevent a legitimate next attempt
  // when the target remains scheduled (e.g. provider still processing media).
  await boss!.cancel("publish-target", job.id);
  await reconcileJobs(boss!);
  queued = await boss!.findJobs("publish-target", { key, queued: true });
  expect(queued).toHaveLength(1);
  expect(queued[0]!.id).not.toBe(job.id);
});
