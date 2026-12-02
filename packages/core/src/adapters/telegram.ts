import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { RemoteError, DomainError, type Remote } from "../domain";
import { request } from "./http";
import type { Credentials, PlatformAdapter } from "./types";
export async function telegram(
  token: string,
  method: string,
  body: Remote | FormData,
): Promise<any> {
  const response = await request(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      ...(body instanceof FormData
        ? { body }
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    },
  );
  if (!response.ok)
    throw new RemoteError(response.status, response.status >= 500);
  const result = await response.json();
  if (!result.ok) throw new RemoteError(Number(result.error_code ?? 400));
  return result.result;
}
export function telegramAdapter(c: Credentials): PlatformAdapter {
  const chat = String(c.meta.chatId ?? c.externalId);
  return {
    platform: "TELEGRAM",
    capabilities: {
      publish: true,
      inbox: true,
      comments: false,
      metrics: false,
    },
    async publish(input) {
      let result: Remote;
      if (!input.media.length)
        result = await telegram(c.token, "sendMessage", {
          chat_id: chat,
          text: input.text,
        });
      else {
        const form = new FormData();
        form.set("chat_id", chat);
        for (const [index, media] of input.media.entries())
          form.set(
            `file${index}`,
            new Blob([await readFile(media.localPath)], { type: media.mime }),
            basename(media.localPath),
          );
        if (input.media.length === 1) {
          const type = input.media[0]!.mime.startsWith("video/")
            ? "video"
            : "photo";
          form.set(type, "attach://file0");
          form.set("caption", input.text);
          result = await telegram(
            c.token,
            type === "video" ? "sendVideo" : "sendPhoto",
            form,
          );
        } else {
          if (input.media.length > 10)
            throw new DomainError(
              "MEDIA_LIMIT",
              "Telegram accepte 10 médias au maximum.",
            );
          form.set(
            "media",
            JSON.stringify(
              input.media.map((m, i) => ({
                type: m.mime.startsWith("video/") ? "video" : "photo",
                media: `attach://file${i}`,
                ...(i === 0 ? { caption: input.text } : {}),
              })),
            ),
          );
          const messages = await telegram(c.token, "sendMediaGroup", form);
          if (
            !Array.isArray(messages) ||
            messages.length !== input.media.length ||
            messages.some((m) => !Number.isSafeInteger(m.message_id))
          )
            throw new RemoteError(200, true);
          await input.saveCheckpoint({
            messageIds: messages.map((m) => m.message_id),
          });
          result = messages[0];
        }
      }
      if (!result.message_id) throw new RemoteError(200, true);
      return {
        externalId: String(result.message_id),
        ...(c.meta.chatUsername
          ? {
              liveUrl: `https://t.me/${c.meta.chatUsername}/${result.message_id}`,
            }
          : {}),
      };
    },
    async sendMessage(recipient, text) {
      const result = await telegram(c.token, "sendMessage", {
        chat_id: recipient,
        text,
      });
      if (!Number.isSafeInteger(result?.message_id))
        throw new RemoteError(200, true);
      return String(result.message_id);
    },
    async unpublish(id, checkpoint) {
      if (
        Array.isArray(checkpoint?.messageIds) &&
        checkpoint.messageIds.length > 1
      ) {
        await telegram(c.token, "deleteMessages", {
          chat_id: chat,
          message_ids: checkpoint.messageIds,
        });
        return;
      }
      await telegram(c.token, "deleteMessage", {
        chat_id: chat,
        message_id: Number(id),
      });
    },
  };
}
