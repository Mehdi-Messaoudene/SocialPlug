import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../packages/db/src/index";
import { DomainError } from "../../packages/core/src/domain";

vi.mock("../../packages/core/src/media", async (original) => ({
  ...(await original<typeof import("../../packages/core/src/media")>()),
  publicMedia: vi.fn(async () => {
    throw new DomainError("STORAGE_UPLOAD_FAILED");
  }),
}));

const { storeAccount } = await import("../../packages/core/src/accounts");
const { savePost, schedulePost, publishTarget, getPost } = await import("../../packages/core/src/posts");
const db = getDb();
const profileId = "fixture-storage-retry";

beforeEach(async () => {
  await db.post.deleteMany({ where: { profileId } });
  await db.account.deleteMany({ where: { profileId } });
  await db.profile.upsert({ where: { id: profileId }, create: { id: profileId, name: "Storage retry" }, update: {} });
});
afterAll(async () => {
  await db.post.deleteMany({ where: { profileId } });
  await db.account.deleteMany({ where: { profileId } });
  await db.profile.deleteMany({ where: { id: profileId } });
  await db.media.deleteMany({ where: { localPath: "fixture/storage-retry.jpg" } });
  await db.$disconnect();
});

describe("stockage indisponible au moment de publier", () => {
  it("laisse pg-boss réessayer sans appeler le réseau social", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const account = await storeAccount("INSTAGRAM", profileId, "ig-fixture", "ig_fixture", "fixture-token");
    const media = await db.media.create({ data: { localPath: "fixture/storage-retry.jpg", mime: "image/jpeg", size: 1n } });
    const p = await savePost({ profileId, text: "Retry", accountIds: [account.id], mediaIds: [media.id] });
    await schedulePost(p.id, new Date(Date.now() - 1000).toISOString(), p.revision);
    const scheduled = await getPost(p.id);
    await expect(publishTarget(scheduled.targets[0]!.id, scheduled.revision)).rejects.toMatchObject({ code: "STORAGE_UPLOAD_FAILED" });
    const after = await getPost(p.id);
    expect(after.targets[0]).toMatchObject({ status: "FAILED", error: "STORAGE_UPLOAD_FAILED", attempts: 1 });
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
