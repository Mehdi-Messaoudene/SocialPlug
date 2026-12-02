import { open, readFile } from "node:fs/promises";
import { api, request, uploadUrl } from "./http";
import { DomainError, RemoteError, type Remote } from "../domain";
import type { Credentials, PlatformAdapter } from "./types";
export function youtubeAdapter(c: Credentials): PlatformAdapter {
  return {
    platform: "YOUTUBE",
    capabilities: {
      publish: true,
      inbox: false,
      comments: true,
      metrics: true,
    },
    async publish(input) {
      const media = input.media[0];
      if (input.media.length !== 1 || !media?.mime.startsWith("video/"))
        throw new DomainError("VIDEO_REQUIRED");
      const size = Number(media.size);
      let session = input.checkpoint.session as string | undefined;
      const finish = async (id: string) => {
        const result = { externalId: id, liveUrl: `https://youtu.be/${id}` };
        await input.saveCheckpoint({
          ...input.checkpoint,
          session,
          videoId: id,
        });
        const thumbnail = input.options._thumbnail;
        if (thumbnail) {
          try {
            const r = await request(
              `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(id)}&uploadType=media`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${c.token}`,
                  "Content-Type": thumbnail.mime,
                },
                body: await readFile(thumbnail.localPath),
              },
            );
            if (!r.ok) throw new RemoteError(r.status);
          } catch {
            return { ...result, warnings: ["THUMBNAIL_FAILED"] };
          }
        }
        return result;
      };
      if (input.checkpoint.videoId)
        return finish(String(input.checkpoint.videoId));
      if (!session) {
        const r = await request(
          "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${c.token}`,
              "Content-Type": "application/json",
              "X-Upload-Content-Length": String(size),
              "X-Upload-Content-Type": media.mime,
            },
            body: JSON.stringify({
              snippet: {
                title: input.options.title || input.text.slice(0, 100),
                description: input.text,
                tags: input.options.tags ?? [],
                categoryId: "22",
              },
              status: {
                privacyStatus: input.options.privacy ?? "private",
                selfDeclaredMadeForKids: Boolean(input.options.madeForKids),
              },
            }),
          },
        );
        if (!r.ok || !r.headers.get("location"))
          throw new RemoteError(r.status);
        session = uploadUrl(r.headers.get("location")!, ["googleapis.com"]);
        await input.saveCheckpoint({ session });
      }
      const probe = await request(uploadUrl(session, ["googleapis.com"]), {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${c.token}`,
          "Content-Length": "0",
          "Content-Range": `bytes */${size}`,
        },
      });
      if (probe.ok) {
        const r = await probe.json();
        return finish(r.id);
      }
      if (probe.status !== 308) throw new RemoteError(probe.status);
      let offset = Number(probe.headers.get("range")?.split("-")[1] ?? -1) + 1;
      const file = await open(media.localPath, "r");
      try {
        while (offset < size) {
          const length = Math.min(8 * 1024 * 1024, size - offset);
          const buffer = Buffer.alloc(length);
          await file.read(buffer, 0, length, offset);
          const r = await request(session, {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${c.token}`,
              "Content-Type": media.mime,
              "Content-Range": `bytes ${offset}-${offset + length - 1}/${size}`,
            },
            body: buffer,
          });
          if (r.ok) {
            const body = await r.json();
            return finish(body.id);
          }
          if (r.status !== 308)
            throw new RemoteError(r.status, r.status >= 500);
          offset += length;
        }
      } finally {
        await file.close();
      }
      throw new RemoteError(0, true);
    },
    async unpublish(id) {
      await api(
        `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(id)}`,
        c.token,
        undefined,
        "DELETE",
      );
    },
    async discover() {
      const channel = await api(
        "https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true",
        c.token,
      );
      const playlist =
        channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!playlist) return [];
      const r = await api(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(playlist)}`,
        c.token,
      );
      return (r.items ?? []).map((v: Remote) => ({
        externalId: v.snippet.resourceId.videoId,
        caption: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        permalink: `https://youtu.be/${v.snippet.resourceId.videoId}`,
        type: "VIDEO",
      }));
    },
    async metrics(ids) {
      const rows = [];
      for (let i = 0; i < ids.length; i += 50) {
        const r = await api(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids
            .slice(i, i + 50)
            .map(encodeURIComponent)
            .join(",")}`,
          c.token,
        );
        rows.push(
          ...(r.items ?? []).map((v: Remote) => ({
            externalId: v.id,
            views: Number(v.statistics.viewCount),
            likes:
              v.statistics.likeCount === undefined
                ? undefined
                : Number(v.statistics.likeCount),
            comments: Number(v.statistics.commentCount ?? 0),
          })),
        );
      }
      return rows;
    },
    async followers() {
      const r = await api(
        "https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true",
        c.token,
      );
      if (r.items?.[0]?.statistics?.hiddenSubscriberCount)
        throw new DomainError("UNAVAILABLE");
      return Number(r.items?.[0]?.statistics?.subscriberCount);
    },
    async comments(id) {
      const r = await api(
        `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&maxResults=100&videoId=${encodeURIComponent(id)}`,
        c.token,
      );
      return (r.items ?? []).map((v: Remote) => ({
        externalId: v.snippet.topLevelComment.id,
        text: v.snippet.topLevelComment.snippet.textOriginal,
        authorHandle: v.snippet.topLevelComment.snippet.authorDisplayName,
        createdAt: v.snippet.topLevelComment.snippet.publishedAt,
      }));
    },
    async replyComment(id, text) {
      return (
        await api(
          "https://www.googleapis.com/youtube/v3/comments?part=snippet",
          c.token,
          { snippet: { parentId: id, textOriginal: text } },
        )
      ).id;
    },
    async moderate(id, action) {
      if (action === "delete")
        await api(
          `https://www.googleapis.com/youtube/v3/comments?id=${encodeURIComponent(id)}`,
          c.token,
          undefined,
          "DELETE",
        );
      else
        await api(
          `https://www.googleapis.com/youtube/v3/comments/setModerationStatus?id=${encodeURIComponent(id)}&moderationStatus=heldForReview`,
          c.token,
          {},
          "POST",
        );
    },
  };
}
export function tiktokAdapter(c: Credentials): PlatformAdapter {
  return {
    platform: "TIKTOK",
    capabilities: {
      publish: true,
      draftOnly: true,
      inbox: false,
      comments: false,
      metrics: true,
    },
    async publish(input) {
      const media = input.media[0];
      if (input.media.length !== 1 || !media?.mime.startsWith("video/"))
        throw new DomainError("VIDEO_REQUIRED");
      const size = Number(media.size);
      const chunkSize = Math.min(size, 32 * 1024 * 1024);
      const chunks = Math.max(1, Math.floor(size / chunkSize));
      let checkpoint = input.checkpoint;
      if (!checkpoint.uploadUrl) {
        const r = await api(
          "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
          c.token,
          {
            source_info: {
              source: "FILE_UPLOAD",
              video_size: size,
              chunk_size: chunkSize,
              total_chunk_count: chunks,
            },
          },
        );
        checkpoint = {
          uploadUrl: r.data.upload_url,
          publishId: r.data.publish_id,
        };
        await input.saveCheckpoint(checkpoint);
      }
      const file = await open(media.localPath, "r");
      try {
        for (
          let index = Number(checkpoint.chunk ?? 0);
          index < chunks;
          index++
        ) {
          const start = index * chunkSize;
          const length = index === chunks - 1 ? size - start : chunkSize;
          const buffer = Buffer.alloc(length);
          await file.read(buffer, 0, length, start);
          const r = await request(
            uploadUrl(checkpoint.uploadUrl, ["tiktokapis.com"]),
            {
              method: "PUT",
              headers: {
                "Content-Type": media.mime,
                "Content-Range": `bytes ${start}-${start + length - 1}/${size}`,
              },
              body: buffer,
            },
          );
          if (!r.ok) throw new RemoteError(r.status, r.status >= 500);
          await input.saveCheckpoint({ ...checkpoint, chunk: index + 1 });
        }
      } finally {
        await file.close();
      }
      return { externalId: checkpoint.publishId, draftOnly: true };
    },
    async discover() {
      const r = await api(
        "https://open.tiktokapis.com/v2/video/list/?fields=id,title,create_time,share_url",
        c.token,
        { max_count: 20 },
      );
      return (r.data?.videos ?? []).map((v: Remote) => ({
        externalId: v.id,
        caption: v.title,
        publishedAt: new Date(v.create_time * 1000).toISOString(),
        permalink: v.share_url,
        type: "VIDEO",
      }));
    },
    async metrics(ids) {
      const rows = [];
      for (let i = 0; i < ids.length; i += 20) {
        const r = await api(
          "https://open.tiktokapis.com/v2/video/query/?fields=id,view_count,like_count,comment_count,share_count",
          c.token,
          { filters: { video_ids: ids.slice(i, i + 20) } },
        );
        rows.push(
          ...(r.data?.videos ?? []).map((v: Remote) => ({
            externalId: v.id,
            views: v.view_count,
            likes: v.like_count,
            comments: v.comment_count,
            shares: v.share_count,
          })),
        );
      }
      return rows;
    },
  };
}
export function linkedinAdapter(c: Credentials): PlatformAdapter {
  const headers = {
    "LinkedIn-Version": process.env.LINKEDIN_API_VERSION ?? "202606",
    "X-Restli-Protocol-Version": "2.0.0",
  };
  return {
    platform: "LINKEDIN",
    capabilities: {
      publish: true,
      inbox: false,
      comments: false,
      metrics: false,
    },
    async publish(input) {
      let content: Remote | undefined;
      if (input.media.length > 1)
        throw new DomainError(
          "MEDIA_LIMIT",
          "LinkedIn : un média dans ce composer.",
        );
      if (input.media[0]) {
        const m = input.media[0];
        const video = m.mime.startsWith("video/");
        const root = video ? "videos" : "images";
        let checkpoint = input.checkpoint;
        if (!checkpoint.asset) {
          const r = await api(
            `https://api.linkedin.com/rest/${root}?action=initializeUpload`,
            c.token,
            {
              initializeUploadRequest: {
                owner: c.externalId,
                ...(video
                  ? {
                      fileSizeBytes: Number(m.size),
                      uploadCaptions: false,
                      uploadThumbnail: false,
                    }
                  : {}),
              },
            },
            "POST",
            headers,
          );
          checkpoint = {
            asset: r.value[video ? "video" : "image"],
            upload: r.value,
          };
          await input.saveCheckpoint(checkpoint);
        }
        if (!checkpoint.uploaded) {
          const bytes = await readFile(m.localPath);
          if (video) {
            const parts = [];
            for (const instruction of checkpoint.upload.uploadInstructions) {
              const r = await request(
                uploadUrl(instruction.uploadUrl, ["licdn.com"]),
                {
                  method: "PUT",
                  headers: { "Content-Type": "application/octet-stream" },
                  body: bytes.subarray(
                    instruction.firstByte,
                    instruction.lastByte + 1,
                  ),
                },
              );
              if (!r.ok) throw new RemoteError(r.status);
              parts.push(r.headers.get("etag"));
            }
            await api(
              "https://api.linkedin.com/rest/videos?action=finalizeUpload",
              c.token,
              {
                finalizeUploadRequest: {
                  video: checkpoint.asset,
                  uploadToken: checkpoint.upload.uploadToken,
                  uploadedPartIds: parts,
                },
              },
              "POST",
              headers,
            );
          } else {
            const r = await request(
              uploadUrl(checkpoint.upload.uploadUrl, ["licdn.com"]),
              {
                method: "PUT",
                headers: {
                  "Content-Type": m.mime,
                  Authorization: `Bearer ${c.token}`,
                },
                body: bytes,
              },
            );
            if (!r.ok) throw new RemoteError(r.status);
          }
          checkpoint = { ...checkpoint, uploaded: true };
          await input.saveCheckpoint(checkpoint);
        }
        const status = await api(
          `https://api.linkedin.com/rest/${root}/${encodeURIComponent(checkpoint.asset)}`,
          c.token,
          undefined,
          "GET",
          headers,
        );
        if (status.status !== "AVAILABLE")
          throw new DomainError("MEDIA_PROCESSING");
        content = {
          media: { id: checkpoint.asset, title: input.options.title ?? "" },
        };
      }
      const r = await request("https://api.linkedin.com/rest/posts", {
        method: "POST",
        headers: {
          ...headers,
          Authorization: `Bearer ${c.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          author: c.externalId,
          commentary: input.text,
          visibility: "PUBLIC",
          distribution: {
            feedDistribution: "MAIN_FEED",
            targetEntities: [],
            thirdPartyDistributionChannels: [],
          },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
          ...(content ? { content } : {}),
        }),
      });
      if (!r.ok) throw new RemoteError(r.status, r.status >= 500);
      const id = r.headers.get("x-restli-id");
      if (!id) throw new RemoteError(200, true);
      return {
        externalId: id,
        liveUrl: `https://www.linkedin.com/feed/update/${id}`,
      };
    },
    async unpublish(id) {
      await api(
        `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}`,
        c.token,
        undefined,
        "DELETE",
        headers,
      );
    },
  };
}
