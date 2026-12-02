import { it, expect, vi, afterEach } from "vitest";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { telegramAdapter } from "../../packages/core/src/adapters/telegram";
afterEach(() => vi.unstubAllGlobals());
const adapter = () =>
  telegramAdapter({
    token: "fixture-token",
    externalId: "fixture-chat",
    meta: { chatId: "fixture-chat" },
  });
it("conserve tous les identifiants d’un album et les retire ensemble", async () => {
  const directory = await mkdtemp(join(tmpdir(), "socialplug-album-"));
  const path = join(directory, "image.png");
  await writeFile(path, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  try {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          result: [{ message_id: 101 }, { message_id: 102 }],
        }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true, result: true }));
    vi.stubGlobal("fetch", fetch);
    const save = vi.fn();
    const result = await adapter().publish({
      targetId: "target",
      text: "Album",
      media: [0, 1].map(() => ({
        localPath: path,
        mime: "image/png",
        size: 8n,
      })),
      options: {},
      checkpoint: {},
      saveCheckpoint: save,
    });
    expect(result.externalId).toBe("101");
    expect(save).toHaveBeenCalledWith({ messageIds: [101, 102] });
    await adapter().unpublish!(result.externalId, { messageIds: [101, 102] });
    expect(fetch.mock.calls[1]![0]).toMatch(/\/deleteMessages$/);
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
      chat_id: "fixture-chat",
      message_ids: [101, 102],
    });
  } finally {
    await unlink(path);
    await rmdir(directory);
  }
});
it("ne journalise pas un message comme envoyé sans identifiant fournisseur", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ ok: true, result: {} })),
  );
  await expect(
    adapter().sendMessage!("contact", "Bonjour"),
  ).rejects.toMatchObject({ code: "DELIVERY_UNKNOWN" });
});
