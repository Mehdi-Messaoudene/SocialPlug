import { beforeEach, afterEach, afterAll, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  readdir,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { getDb } from "../../packages/db/src/index";
import { storeAccount } from "../../packages/core/src/accounts";
import {
  inspectEditorialFolder,
  importEditorialDrafts,
} from "../../packages/core/src/editorial-import";
import { savePost } from "../../packages/core/src/posts";
const db = getDb();
const profile = "fixture-editorial";
let root: string,
  source: string,
  archive: string,
  accountIds: string[],
  calendar: any;
const json = async (name: string, value: unknown) =>
  writeFile(path.join(source, name), "\uFEFF" + JSON.stringify(value), "utf8");
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "socialplug-editorial-tests-"));
  source = path.join(root, "source");
  archive = path.join(root, "archive");
  await mkdir(source);
  await mkdir(archive);
  vi.stubEnv("MEDIA_ARCHIVE_DIR", archive);
  await db.profile.upsert({
    where: { id: profile },
    create: { id: profile, name: "Recette import" },
    update: {},
  });
  accountIds = [];
  for (const platform of ["INSTAGRAM", "FACEBOOK"] as const) {
    const account = await storeAccount(
      platform,
      profile,
      "fixture-editorial-" + platform,
      "Recette",
      "fixture-token",
    );
    accountIds.push(account.id);
  }
  const png = await sharp({
    create: { width: 400, height: 500, channels: 3, background: "#14b8a6" },
  })
    .png()
    .toBuffer();
  const jpg = await sharp(png).jpeg().toBuffer();
  const files = [
    ["a.png", png],
    ["b.png", png],
    [
      "video.mp4",
      Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]),
    ],
    ["cover.jpg", jpg],
    ["video.srt", Buffer.from("1\n00:00:00,000 --> 00:00:01,000\nRecette")],
  ] as const;
  const inventory = [];
  for (const [file, bytes] of files) {
    await writeFile(path.join(source, file), bytes);
    inventory.push({
      fichier: file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  await json("INVENTAIRE_SOURCES.json", inventory);
  const base = {
    networks: "Instagram + Facebook",
    caption: "Légende française conservée.",
    proposed: "2026-11-02",
    time: "20:30",
  };
  calendar = {
    fuseau: "Africa/Algiers",
    items: [
      { ...base, id: "image", title: "Image", kind: "Image", media: ["a.png"] },
      {
        ...base,
        id: "carousel",
        title: "Carrousel",
        kind: "Carrousel",
        media: ["b.png", "a.png"],
      },
      {
        ...base,
        id: "reel",
        title: "Reel",
        kind: "Reel",
        media: ["video.mp4", "cover.jpg", "video.srt"],
      },
    ],
  };
  await json("Calendrier_editorial_Mois_4.json", calendar);
});
afterEach(async () => {
  await db.post.deleteMany({ where: { profileId: profile } });
  await db.media.deleteMany({ where: { localPath: { startsWith: archive } } });
  await db.setting.deleteMany({
    where: {
      key: { startsWith: "editorial-import:" },
      value: { path: ["source"], equals: source },
    },
  });
  await db.account.deleteMany({ where: { profileId: profile } });
  await db.profile.deleteMany({ where: { id: profile } });
  vi.unstubAllEnvs();
  if (
    path.dirname(root) !== path.resolve(tmpdir()) ||
    !path.basename(root).startsWith("socialplug-editorial-tests-")
  )
    throw new Error("Unsafe cleanup");
  await rm(root, { recursive: true, force: true });
});
afterAll(() => db.$disconnect());
it("lit le BOM, convertit les photos et conserve ordre, date et annexes séparées", async () => {
  const plan = await inspectEditorialFolder(source);
  expect(plan.items[0]!.scheduledFor).toBe("2026-11-02T19:30:00.000Z");
  expect(plan.items[1]!.publishable.map((x) => x.source)).toEqual([
    "b.png",
    "a.png",
  ]);
  expect(plan.items[2]!.publishable).toHaveLength(1);
  expect(plan.items[2]!.attachments).toHaveLength(2);
  expect(
    (await sharp(plan.items[0]!.publishable[0]!.bytes).metadata()).format,
  ).toBe("jpeg");
  expect(
    (await readFile(path.join(source, "a.png"))).subarray(0, 8).toString("hex"),
  ).toBe("89504e470d0a1a0a");
});
it("refuse un fichier modifié avant toute écriture", async () => {
  await writeFile(path.join(source, "a.png"), "modified");
  await expect(inspectEditorialFolder(source)).rejects.toMatchObject({
    code: "IMPORT_HASH_MISMATCH",
  });
  expect(await db.post.count({ where: { profileId: profile } })).toBe(0);
  expect(await readdir(archive)).toEqual([]);
});
it("refuse un chemin hors dossier et les identifiants en double", async () => {
  await json("INVENTAIRE_SOURCES.json", [
    { fichier: "../outside.png", sha256: "a".repeat(64) },
  ]);
  await expect(inspectEditorialFolder(source)).rejects.toMatchObject({
    code: "IMPORT_PATH",
  });
  calendar.items[1].id = "image";
  await json("Calendrier_editorial_Mois_4.json", calendar);
  await expect(inspectEditorialFolder(source)).rejects.toMatchObject({
    code: "IMPORT_DUPLICATE_ID",
  });
});
it("importe atomiquement des brouillons datés pour les deux comptes, sans approbation ni cloud", async () => {
  const plan = await inspectEditorialFolder(source);
  expect((await importEditorialDrafts(plan, accountIds)).created).toBe(true);
  const posts = await db.post.findMany({
    where: { profileId: profile },
    include: {
      targets: true,
      media: { include: { media: true }, orderBy: { order: "asc" } },
    },
  });
  expect(posts).toHaveLength(3);
  for (const post of posts) {
    expect(post.status).toBe("DRAFT");
    expect(post.approvedAt).toBeNull();
    expect(post.scheduledFor!.toISOString()).toBe("2026-11-02T19:30:00.000Z");
    expect(post.targets).toHaveLength(2);
    expect(post.targets.every((x) => x.status === "DRAFT")).toBe(true);
    expect(post.media.every((x) => x.media.storagePath === null)).toBe(true);
  }
  expect(posts.reduce((n, p) => n + p.media.length, 0)).toBe(4);
  const first = posts[0]!;
  await savePost(
    {
      profileId: profile,
      text: "Modification manuelle",
      accountIds,
      mediaIds: first.media.map((x) => x.mediaId),
    },
    first.id,
  );
  expect((await importEditorialDrafts(plan, accountIds)).created).toBe(false);
  expect(
    (await db.post.findUniqueOrThrow({ where: { id: first.id } })).text,
  ).toBe("Modification manuelle");
  expect(await readdir(archive)).toHaveLength(4);
  await expect(
    importEditorialDrafts({ ...plan, fingerprint: "changed" }, accountIds),
  ).rejects.toMatchObject({ code: "IMPORT_CHANGED" });
});
it("déduplique deux imports concurrents et supprime les fichiers d’une transaction annulée", async () => {
  const plan = await inspectEditorialFolder(source);
  plan.items[1]!.caption = "x".repeat(60001);
  await expect(importEditorialDrafts(plan, accountIds)).rejects.toThrow();
  expect(await db.post.count({ where: { profileId: profile } })).toBe(0);
  expect(await readdir(archive)).toEqual([]);
  const valid = await inspectEditorialFolder(source);
  const result = await Promise.all([
    importEditorialDrafts(valid, accountIds),
    importEditorialDrafts(valid, accountIds),
  ]);
  expect(result.filter((x) => x.created)).toHaveLength(1);
  expect(await db.post.count({ where: { profileId: profile } })).toBe(3);
  expect(await readdir(archive)).toHaveLength(4);
});
