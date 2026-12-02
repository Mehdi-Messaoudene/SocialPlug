import { spawn } from "node:child_process";
import { mkdir, readdir, stat, unlink, rename } from "node:fs/promises";
import path from "node:path";
import notifier from "node-notifier";
import { getDb } from "../../db/src/index";
import { required, DomainError } from "./domain";
export async function notify(kind: string, message: string) {
  const latest = await getDb().notification.findFirst({
    where: {
      kind,
      message,
      createdAt: { gt: new Date(Date.now() - 15 * 60000) },
    },
  });
  if (latest) return;
  await getDb().notification.create({ data: { kind, message } });
  if (
    process.platform === "win32" &&
    process.env.WINDOWS_NOTIFICATIONS !== "false"
  )
    notifier.notify({ title: "SocialPlug", message }, () => {});
}
export async function backupDatabase() {
  const url = new URL(required("DATABASE_URL"));
  const directory = path.resolve(process.env.BACKUP_DIR ?? ".local/backups");
  await mkdir(directory, { recursive: true });
  const file = path.join(
    directory,
    `socialplug-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`,
  );
  const temporary = `${file}.part`;
  const command =
    process.env.PG_DUMP_PATH ??
    (process.platform === "win32"
      ? "C:/Program Files/PostgreSQL/16/bin/pg_dump.exe"
      : "pg_dump");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      command,
      ["--format=custom", "--no-owner", "--no-acl", "--file", temporary],
      {
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...process.env,
          PGHOST: url.hostname,
          PGPORT: url.port || "5432",
          PGDATABASE: url.pathname.slice(1),
          PGUSER: decodeURIComponent(url.username),
          PGPASSWORD: decodeURIComponent(url.password),
          PGSSLMODE: url.searchParams.get("sslmode") ?? "prefer",
        },
      },
    );
    child.on("error", () => reject(new DomainError("BACKUP_FAILED")));
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new DomainError("BACKUP_FAILED")),
    );
  });
  await rename(temporary, file);
  if ((await stat(file)).size === 0) throw new DomainError("BACKUP_EMPTY");
  const files = (await readdir(directory))
    .filter((name) => /^socialplug-.*\.dump$/.test(name))
    .sort()
    .reverse();
  for (const old of files.slice(4)) await unlink(path.join(directory, old));
  await notify(
    "BACKUP_COMPLETE",
    "Sauvegarde PostgreSQL locale terminée (4 copies conservées).",
  );
  return { file };
}
