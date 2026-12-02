import { readFile } from "node:fs/promises";
import { api, request } from "./http";
import { DomainError, RemoteError, type Remote } from "../domain";
import type { Credentials, PlatformAdapter } from "./types";
export function blueskyService(value = "https://bsky.social") {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !(url.hostname === "bsky.social" || url.hostname.endsWith(".bsky.network"))
  )
    throw new DomainError(
      "UNSUPPORTED_PDS",
      "Ce connecteur accepte les serveurs hébergés par Bluesky.",
    );
  return url.origin;
}
export const bsky = (
  method: string,
  token?: string,
  body?: unknown,
  service?: string,
) => api(blueskyService(service) + "/xrpc/" + method, token, body);
export function blueskyAdapter(c: Credentials): PlatformAdapter {
  const root = blueskyService(c.meta.pds) + "/xrpc/";
  const call = (method: string, token?: string, body?: unknown) =>
    bsky(method, token, body, c.meta.pds);
  return {
    platform: "BLUESKY",
    capabilities: {
      publish: true,
      inbox: false,
      comments: true,
      metrics: true,
    },
    async publish(input) {
      if ([...input.text].length > 300)
        throw new DomainError(
          "TEXT_LIMIT",
          "Bluesky : 300 caractères maximum.",
        );
      const record: Remote = {
        $type: "app.bsky.feed.post",
        text: input.text,
        createdAt: new Date().toISOString(),
      };
      if (input.media.length) {
        if (input.media.length === 1 && input.media[0]!.mime === "video/mp4") {
          const session = await call("com.atproto.server.getSession", c.token);
          if (session.emailConfirmed === false)
            throw new DomainError(
              "BLUESKY_EMAIL_REQUIRED",
              "Vérifiez l’adresse email de votre compte Bluesky avant l’envoi de vidéos.",
            );
          const response = await request(root + "com.atproto.repo.uploadBlob", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${c.token}`,
              "Content-Type": "video/mp4",
            },
            body: await readFile(input.media[0]!.localPath),
          });
          if (!response.ok) throw new RemoteError(response.status);
          record.embed = {
            $type: "app.bsky.embed.video",
            video: (await response.json()).blob,
          };
        } else {
          if (
            input.media.length > 4 ||
            input.media.some((m) => !m.mime.startsWith("image/"))
          )
            throw new DomainError(
              "MEDIA_LIMIT",
              "Bluesky : 4 images maximum dans ce composer.",
            );
          const images = [];
          for (const media of input.media) {
            const r = await request(root + "com.atproto.repo.uploadBlob", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${c.token}`,
                "Content-Type": media.mime,
              },
              body: await readFile(media.localPath),
            });
            if (!r.ok) throw new RemoteError(r.status);
            images.push({
              alt: input.options.alt ?? "",
              image: (await r.json()).blob,
            });
          }
          record.embed = { $type: "app.bsky.embed.images", images };
        }
      }
      const result = await call("com.atproto.repo.putRecord", c.token, {
        repo: c.externalId,
        collection: "app.bsky.feed.post",
        rkey: input.targetId,
        record,
      });
      return {
        externalId: result.uri,
        liveUrl: `https://bsky.app/profile/${c.externalId}/post/${input.targetId}`,
      };
    },
    async unpublish(uri) {
      await call("com.atproto.repo.deleteRecord", c.token, {
        repo: c.externalId,
        collection: "app.bsky.feed.post",
        rkey: uri.split("/").at(-1),
      });
    },
    async discover() {
      const r = await call(
        `app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(c.externalId)}&limit=100`,
        c.token,
      );
      return (r.feed ?? []).map((v: Remote) => ({
        externalId: v.post.uri,
        caption: v.post.record.text ?? "",
        publishedAt: v.post.record.createdAt,
        type: "POST",
        permalink: `https://bsky.app/profile/${c.externalId}/post/${v.post.uri.split("/").at(-1)}`,
      }));
    },
    async metrics(ids) {
      const rows = [];
      for (let i = 0; i < ids.length; i += 25) {
        const r = await call(
          `app.bsky.feed.getPosts?${ids
            .slice(i, i + 25)
            .map((id) => `uris=${encodeURIComponent(id)}`)
            .join("&")}`,
          c.token,
        );
        rows.push(
          ...(r.posts ?? []).map((p: Remote) => ({
            externalId: p.uri,
            likes: p.likeCount,
            comments: p.replyCount,
            shares: p.repostCount,
          })),
        );
      }
      return rows;
    },
    async followers() {
      return Number(
        (
          await call(
            `app.bsky.actor.getProfile?actor=${encodeURIComponent(c.externalId)}`,
            c.token,
          )
        ).followersCount,
      );
    },
    async notifications() {
      const r = await call(
        "app.bsky.notification.listNotifications?limit=100",
        c.token,
      );
      return (r.notifications ?? [])
        .filter((n: Remote) => ["reply", "mention", "quote"].includes(n.reason))
        .map((n: Remote) => ({
          externalId: n.uri,
          text: n.record?.text ?? "",
          kind: n.reason === "mention" ? "MENTION" : "REPLY",
          authorId: n.author.did,
          authorHandle: n.author.handle,
          createdAt: n.indexedAt,
        }));
    },
    async comments(id) {
      const r = await call(
        `app.bsky.feed.getPostThread?uri=${encodeURIComponent(id)}&depth=1`,
        c.token,
      );
      return (r.thread?.replies ?? [])
        .filter((v: Remote) => v.post)
        .map((v: Remote) => ({
          externalId: v.post.uri,
          text: v.post.record.text,
          authorId: v.post.author.did,
          authorHandle: v.post.author.handle,
          createdAt: v.post.record.createdAt,
        }));
    },
    async replyComment(id, text) {
      const thread = await call(
        `app.bsky.feed.getPostThread?uri=${encodeURIComponent(id)}&depth=0`,
        c.token,
      );
      const parent = {
        uri: thread.thread.post.uri,
        cid: thread.thread.post.cid,
      };
      const reply = thread.thread.post.record.reply;
      const result = await call("com.atproto.repo.createRecord", c.token, {
        repo: c.externalId,
        collection: "app.bsky.feed.post",
        record: {
          $type: "app.bsky.feed.post",
          text,
          createdAt: new Date().toISOString(),
          reply: { root: reply?.root ?? parent, parent },
        },
      });
      return result.uri;
    },
  };
}
