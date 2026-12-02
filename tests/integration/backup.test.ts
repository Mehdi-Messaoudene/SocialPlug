import { afterAll, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { backupDatabase } from "../../packages/core/src/windows";
import { getDb } from "../../packages/db/src/index";
afterAll(async () => {
  await getDb().$disconnect();
});
it("produit un vrai dump PostgreSQL lisible par pg_restore", async () => {
  if (new URL(process.env.DATABASE_URL!).pathname !== "/socialplug_test")
    throw new Error("Base de test requise");
  const previous = process.env.BACKUP_DIR;
  const backupRoot = await mkdtemp(
    path.join(tmpdir(), "socialplug-test-backups-"),
  );
  process.env.BACKUP_DIR = backupRoot;
  try {
    const result = await backupDatabase();
    expect((await stat(result.file)).size).toBeGreaterThan(1000);
    const listed = spawnSync(
      "C:/Program Files/PostgreSQL/16/bin/pg_restore.exe",
      ["--list", result.file],
      { encoding: "utf8", windowsHide: true },
    );
    expect(listed.status).toBe(0);
    expect(listed.stdout).toContain("public Profile");
    expect(listed.stdout).toContain("public Message");
  } finally {
    if (previous === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = previous;
    await rm(backupRoot, { recursive: true, force: true });
  }
});
