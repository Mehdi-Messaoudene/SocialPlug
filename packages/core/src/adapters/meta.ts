import { api, graph } from "./http";
import { DomainError, type Remote } from "../domain";
import type { Credentials, PlatformAdapter, PublishInput } from "./types";
export function metaAdapter(
  platform: "INSTAGRAM" | "FACEBOOK" | "WHATSAPP" | "THREADS",
  c: Credentials,
): PlatformAdapter {
  const threads = platform === "THREADS";
  const call = (path: string, body?: unknown, method?: string) =>
    threads
      ? api(`https://graph.threads.net/v1.0/${path}`, c.token, body, method)
      : graph(path, c.token, body, method);
  const check = async (id: string) => {
    const status = await call(
      `${encodeURIComponent(id)}?fields=${threads ? "status,error_message" : "status_code"}`,
    );
    if (["ERROR", "EXPIRED"].includes(status.status_code ?? status.status))
      throw new DomainError("MEDIA_REJECTED", "Le réseau a refusé le média.");
    if (
      !["FINISHED", "PUBLISHED"].includes(status.status_code ?? status.status)
    )
      throw new DomainError("MEDIA_PROCESSING", "Le réseau prépare le média.");
  };
  async function container(input: PublishInput) {
    if (input.checkpoint.containerId) {
      await check(input.checkpoint.containerId);
      return input.checkpoint.containerId;
    }
    if (input.media.some((m) => !m.publicUrl))
      throw new DomainError(
        "PUBLIC_MEDIA_REQUIRED",
        "Configurer Supabase Storage pour ce réseau.",
      );
    const create = async (data: Remote) =>
      String(
        (await call(`${c.externalId}/${threads ? "threads" : "media"}`, data))
          .id,
      );
    const children: string[] = input.checkpoint.children ?? [];
    if (input.media.length > 1) {
      for (let i = children.length; i < input.media.length; i++) {
        const m = input.media[i]!;
        children.push(
          await create({
            media_type: m.mime.startsWith("video/") ? "VIDEO" : "IMAGE",
            [m.mime.startsWith("video/") ? "video_url" : "image_url"]:
              m.publicUrl,
            is_carousel_item: true,
          }),
        );
        await input.saveCheckpoint({ children });
      }
      for (const id of children) await check(id);
    }
    const media = input.media[0];
    const data: Remote =
      input.media.length > 1
        ? { media_type: "CAROUSEL", children: children.join(",") }
        : media
          ? {
              [media.mime.startsWith("video/") ? "video_url" : "image_url"]:
                media.publicUrl,
              ...(threads
                ? {
                    media_type: media.mime.startsWith("video/")
                      ? "VIDEO"
                      : "IMAGE",
                  }
                : media.mime.startsWith("video/")
                  ? {
                      media_type:
                        input.options.kind === "STORIES" ? "STORIES" : "REELS",
                    }
                  : input.options.kind === "STORIES"
                    ? { media_type: "STORIES" }
                    : {}),
            }
          : { media_type: "TEXT" };
    if (!threads && !media)
      throw new DomainError("MEDIA_REQUIRED", "Instagram exige un média.");
    data[threads ? "text" : "caption"] = input.text;
    if (threads && input.options.replyTo)
      data.reply_to_id = input.options.replyTo;
    // Optional Reel cover: Instagram fetches it itself, so only public https URLs are accepted.
    if (
      !threads &&
      data.media_type === "REELS" &&
      typeof input.options.coverUrl === "string" &&
      /^https:\/\/\S+$/i.test(input.options.coverUrl)
    )
      data.cover_url = input.options.coverUrl;
    const id = await create(data);
    await input.saveCheckpoint({ children, containerId: id });
    await check(id);
    return id;
  }
  const adapter: PlatformAdapter = {
    platform,
    capabilities: {
      publish: platform !== "WHATSAPP",
      inbox: ["INSTAGRAM", "FACEBOOK", "WHATSAPP"].includes(platform),
      comments: platform !== "WHATSAPP",
      metrics: platform !== "WHATSAPP",
      ads: platform === "FACEBOOK",
    },
    async publish(input) {
      if (platform === "WHATSAPP")
        throw new DomainError(
          "UNSUPPORTED",
          "WhatsApp est un canal de messagerie.",
        );
      if (platform === "FACEBOOK") {
        if (input.media.some((m) => !m.publicUrl))
          throw new DomainError("PUBLIC_MEDIA_REQUIRED");
        const first = input.media[0];
        if (input.options.kind === "STORIES") {
          // Page photo story: upload the photo unpublished, then publish it as a story.
          if (input.media.length !== 1 || !first?.mime.startsWith("image/"))
            throw new DomainError(
              "MEDIA_LIMIT",
              "Une story Facebook accepte une seule image.",
            );
          let photoId: string | undefined = input.checkpoint.storyPhotoId;
          if (!photoId) {
            photoId = String(
              (
                await call(`${c.externalId}/photos`, {
                  url: first.publicUrl,
                  published: false,
                })
              ).id,
            );
            await input.saveCheckpoint({ storyPhotoId: photoId });
          }
          const r = await call(`${c.externalId}/photo_stories`, {
            photo_id: photoId,
          });
          return {
            externalId: String(r.post_id ?? r.id ?? photoId),
            liveUrl: `https://facebook.com/${c.externalId}`,
          };
        }
        if (first?.mime.startsWith("video/")) {
          if (input.media.length !== 1) throw new DomainError("MEDIA_LIMIT");
          const r = await call(`${c.externalId}/videos`, {
            file_url: first.publicUrl,
            description: input.text,
          });
          return { externalId: r.id, liveUrl: `https://facebook.com/${r.id}` };
        }
        const photos: string[] = input.checkpoint.photos ?? [];
        for (let i = photos.length; i < input.media.length; i++) {
          const r = await call(`${c.externalId}/photos`, {
            url: input.media[i]!.publicUrl,
            published: false,
          });
          photos.push(r.id);
          await input.saveCheckpoint({ photos });
        }
        const r = await call(`${c.externalId}/feed`, {
          message: input.text,
          ...(photos.length
            ? { attached_media: photos.map((id) => ({ media_fbid: id })) }
            : {}),
        });
        return { externalId: r.id, liveUrl: `https://facebook.com/${r.id}` };
      }
      const id = await container(input);
      const r = await call(
        `${c.externalId}/${threads ? "threads_publish" : "media_publish"}`,
        { creation_id: id },
      );
      const p: Remote = await call(`${r.id}?fields=permalink`).catch(
        () => ({}),
      );
      return { externalId: r.id, liveUrl: p.permalink };
    },
    async sendMessage(recipient, text, template) {
      if (platform === "WHATSAPP") {
        const r = await call(`${c.externalId}/messages`, {
          messaging_product: "whatsapp",
          to: recipient,
          ...(template
            ? { type: "template", template }
            : { type: "text", text: { body: text } }),
        });
        return r.messages?.[0]?.id;
      }
      const r = await call(`${c.externalId}/messages`, {
        recipient: { id: recipient },
        message: { text },
        ...(platform === "FACEBOOK" ? { messaging_type: "RESPONSE" } : {}),
      });
      return r.message_id;
    },
    async privateReply(id, text) {
      const r =
        platform === "FACEBOOK"
          ? await call(`${id}/private_replies`, { message: text })
          : await call(`${c.externalId}/messages`, {
              recipient: { comment_id: id },
              message: { text },
            });
      return r.id ?? r.message_id;
    },
    async replyComment(id, text) {
      if (threads) {
        const r = await call(`${c.externalId}/threads`, {
          media_type: "TEXT",
          text,
          reply_to_id: id,
        });
        const published = await call(`${c.externalId}/threads_publish`, {
          creation_id: r.id,
        });
        return published.id;
      }
      return (
        await call(
          `${id}/${platform === "INSTAGRAM" ? "replies" : "comments"}`,
          { message: text },
        )
      ).id;
    },
    async moderate(id, action) {
      if (action === "delete") await call(id, undefined, "DELETE");
      else {
        if (threads) throw new DomainError("UNSUPPORTED");
        await call(
          id,
          platform === "INSTAGRAM" ? { hide: true } : { is_hidden: true },
        );
      }
    },
    async unpublish(id) {
      if (platform === "INSTAGRAM")
        throw new DomainError(
          "UNSUPPORTED",
          "L’API Instagram ne permet pas la suppression de publications.",
        );
      await call(id, undefined, "DELETE");
    },
    async discover() {
      const fields =
        platform === "FACEBOOK"
          ? "id,message,created_time,permalink_url"
          : threads
            ? "id,text,timestamp,permalink,media_type"
            : "id,caption,timestamp,permalink,media_type";
      const r = await call(
        `${c.externalId}/${platform === "FACEBOOK" ? "posts" : threads ? "threads" : "media"}?fields=${fields}&limit=100`,
      );
      return (r.data ?? []).map((p: Remote) => ({
        externalId: p.id,
        caption: p.caption ?? p.text ?? p.message ?? "",
        publishedAt: p.timestamp ?? p.created_time,
        permalink: p.permalink ?? p.permalink_url,
        type: p.media_type ?? "POST",
      }));
    },
    async comments(id) {
      const r = await call(
        `${id}/${threads ? "replies" : "comments"}?fields=${threads ? "id,text,username,timestamp" : platform === "FACEBOOK" ? "id,message,from,created_time" : "id,text,from,username,timestamp"}&limit=100`,
      );
      return (r.data ?? []).map((p: Remote) => ({
        externalId: p.id,
        text: p.text ?? p.message ?? "",
        authorHandle: p.username ?? p.from?.name ?? "",
        authorId: p.from?.id,
        createdAt: p.timestamp ?? p.created_time,
      }));
    },
    async metrics(ids) {
      const rows = [];
      for (const id of ids) {
        const metrics = threads
          ? "views,likes,replies,reposts,quotes"
          : platform === "INSTAGRAM"
            ? (process.env.INSTAGRAM_METRICS ??
              "views,reach,likes,comments,shares,saved")
            : (process.env.FACEBOOK_METRICS ??
              "post_impressions_unique,post_clicks");
        const r = await call(`${id}/insights?metric=${metrics}`);
        const raw = Object.fromEntries(
          (r.data ?? []).map((v: Remote) => [
            v.name,
            v.total_value?.value ?? v.values?.[0]?.value,
          ]),
        );
        rows.push({
          externalId: id,
          views: raw.views,
          reach: raw.reach ?? raw.post_impressions_unique,
          likes: raw.likes,
          comments: raw.comments ?? raw.replies,
          shares: raw.shares ?? raw.reposts,
          saves: raw.saved,
          clicks: raw.post_clicks,
        });
      }
      return rows;
    },
    async followers() {
      if (threads) {
        const r = await call(
          `${c.externalId}/threads_insights?metric=followers_count`,
        );
        const value =
          r.data?.[0]?.total_value?.value ?? r.data?.[0]?.values?.[0]?.value;
        if (typeof value !== "number") throw new DomainError("UNAVAILABLE");
        return value;
      }
      const r = await call(`${c.externalId}?fields=followers_count`);
      if (typeof r.followers_count !== "number")
        throw new DomainError("UNAVAILABLE");
      return r.followers_count;
    },
    async conversations() {
      const r = await call(
        `${c.externalId}/conversations?fields=id,participants,messages.limit(50){id,message,from,created_time}&limit=100${platform === "INSTAGRAM" ? "&platform=instagram" : ""}`,
      );
      return r.data ?? [];
    },
  };
  if (platform === "WHATSAPP") {
    delete adapter.discover;
    delete adapter.metrics;
    delete adapter.followers;
    delete adapter.comments;
    delete adapter.replyComment;
    delete adapter.privateReply;
    delete adapter.moderate;
    delete adapter.conversations;
  }
  if (threads) {
    delete adapter.sendMessage;
    delete adapter.privateReply;
    delete adapter.conversations;
  }
  return adapter;
}
