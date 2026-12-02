import { randomBytes, createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "../../db/src/index";
import { encryptToken, decryptToken } from "../../shared/src/crypto";
import {
  DomainError,
  required,
  platformSchema,
  type Platform,
  type Remote,
} from "./domain";
import { api, graph, graphBase, request } from "./adapters/http";
import { telegram, telegramAdapter } from "./adapters/telegram";
import { bsky, blueskyAdapter, blueskyService } from "./adapters/bluesky";
import { metaAdapter } from "./adapters/meta";
import {
  youtubeAdapter,
  tiktokAdapter,
  linkedinAdapter,
} from "./adapters/video";
import type { Credentials, PlatformAdapter } from "./adapters/types";
import { getIntegrationValues } from "./integration-settings";
import type { IntegrationGroupId } from "../../shared/src/integrations";
const db = () => getDb();
const safeSelect = {
  id: true,
  profileId: true,
  platform: true,
  externalId: true,
  username: true,
  status: true,
  tokenExpiresAt: true,
  scopes: true,
  meta: true,
} as const;
export const listAccounts = () =>
  db().account.findMany({ select: safeSelect, orderBy: { createdAt: "asc" } });
export const getAccount = (id: string) =>
  db().account.findUniqueOrThrow({ where: { id }, select: safeSelect });
export async function storeAccount(
  platform: Platform,
  profileId: string,
  externalId: string,
  username: string,
  token: string,
  refreshToken?: string,
  expiresIn?: number,
  meta: Remote = {},
) {
  if (!externalId || !token) throw new DomainError("INVALID_PROVIDER_RESPONSE");
  const existing = await db().account.findUnique({
    where: { platform_externalId: { platform, externalId } },
  });
  const id = existing?.id ?? randomUUID();
  const data = {
    profileId,
    username,
    status: "CONNECTED" as const,
    tokenEnc: encryptToken(token, required("TOKEN_ENC_KEY"), `${id}:access`),
    refreshTokenEnc: refreshToken
      ? encryptToken(refreshToken, required("TOKEN_ENC_KEY"), `${id}:refresh`)
      : null,
    tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
    meta,
  };
  await db().account.upsert({
    where: { id },
    create: { id, platform, externalId, scopes: [], ...data },
    update: data,
  });
  return getAccount(id);
}
export async function connectTelegram(input: unknown) {
  const v = z
    .object({
      token: z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
      chatId: z.string().min(1),
      profileId: z.string().default("default"),
    })
    .parse(input);
  const me = await telegram(v.token, "getMe", {});
  const chat = await telegram(v.token, "getChat", { chat_id: v.chatId });
  const member = await telegram(v.token, "getChatMember", {
    chat_id: chat.id,
    user_id: me.id,
  });
  if (
    chat.type === "channel" &&
    !["administrator", "creator"].includes(member.status)
  )
    throw new DomainError("BOT_ADMIN_REQUIRED");
  return storeAccount(
    "TELEGRAM",
    v.profileId,
    String(chat.id),
    chat.title ?? chat.username ?? String(chat.id),
    v.token,
    undefined,
    undefined,
    {
      chatId: String(chat.id),
      chatUsername: chat.username,
      botId: String(me.id),
      offset: 0,
    },
  );
}
export async function connectBluesky(input: unknown) {
  const v = z
    .object({
      identifier: z.string().min(1),
      password: z.string().min(1),
      profileId: z.string().default("default"),
    })
    .parse(input);
  const session = await bsky("com.atproto.server.createSession", undefined, {
    identifier: v.identifier,
    password: v.password,
  });
  return storeAccount(
    "BLUESKY",
    v.profileId,
    session.did,
    session.handle,
    session.accessJwt,
    session.refreshJwt,
    3600,
    {
      did: session.did,
      pds: blueskyService(
        session.didDoc?.service?.find((s: Remote) =>
          s.id?.endsWith("#atproto_pds"),
        )?.serviceEndpoint,
      ),
    },
  );
}
export async function connectWhatsapp(input: unknown) {
  const v = z
    .object({
      phoneId: z.string().regex(/^\d+$/),
      token: z.string().min(10),
      businessId: z.string().regex(/^\d+$/),
      profileId: z.string().default("default"),
    })
    .parse(input);
  const phone = await graph(
    `${v.phoneId}?fields=display_phone_number,verified_name`,
    v.token,
  );
  return storeAccount(
    "WHATSAPP",
    v.profileId,
    v.phoneId,
    phone.verified_name ?? phone.display_phone_number,
    v.token,
    undefined,
    undefined,
    { businessId: v.businessId },
  );
}
export async function disconnectAccount(id: string) {
  await db().account.update({
    where: { id },
    data: {
      status: "DISCONNECTED",
      tokenEnc: null,
      refreshTokenEnc: null,
      tokenExpiresAt: null,
    },
  });
}
const oauthConfig = async (
  platform: Platform,
  accessLevel: "basic" | "publish" | "full" = "publish",
): Promise<Remote> => {
  const group: Partial<Record<Platform, IntegrationGroupId>> = {
    FACEBOOK: "meta",
    INSTAGRAM: "meta",
    YOUTUBE: "youtube",
    LINKEDIN: "linkedin",
    THREADS: "threads",
    TIKTOK: "tiktok",
  };
  const selected = group[platform];
  if (!selected) throw new DomainError("OAUTH_UNSUPPORTED");
  const values = await getIntegrationValues(selected);
  const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  const relay = ["TIKTOK", "THREADS"].includes(platform)
    ? (await getIntegrationValues("relay")).RELAY_URL
    : undefined;
  if (["TIKTOK", "THREADS"].includes(platform) && !relay)
    throw new DomainError(
      "CONFIGURATION_REQUIRED",
      "Renseignez l’adresse du relais dans Réglages → Identifiants des applications.",
    );
  const redirects = ["TIKTOK", "THREADS"].includes(platform)
    ? `${relay!.replace(/\/$/, "")}/oauth/${platform.toLowerCase()}`
    : `${origin}/oauth/callback/${platform.toLowerCase()}`;
  const metaScopes = [
    "pages_show_list",
    "pages_read_engagement",
    "business_management",
  ];
  if (platform === "INSTAGRAM") {
    metaScopes.push("instagram_basic");
    if (accessLevel !== "basic")
      metaScopes.push(
        "instagram_content_publish",
        "instagram_manage_comments",
        "instagram_manage_messages",
      );
  } else {
    if (accessLevel !== "basic") metaScopes.push("pages_manage_posts");
    if (accessLevel === "full")
      metaScopes.push("pages_messaging", "ads_read", "ads_management");
  }
  const configs: Partial<Record<Platform, Remote>> = {
    FACEBOOK: {
      auth: `https://www.facebook.com/${process.env.META_GRAPH_VERSION ?? "v24.0"}/dialog/oauth`,
      token: `${graphBase()}/oauth/access_token`,
      client: values.META_APP_ID,
      secret: values.META_APP_SECRET,
      scope: metaScopes.join(","),
    },
    YOUTUBE: {
      auth: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      client: values.GOOGLE_CLIENT_ID,
      secret: values.GOOGLE_CLIENT_SECRET,
      scope:
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
    },
    LINKEDIN: {
      auth: "https://www.linkedin.com/oauth/v2/authorization",
      token: "https://www.linkedin.com/oauth/v2/accessToken",
      client: values.LINKEDIN_CLIENT_ID,
      secret: values.LINKEDIN_CLIENT_SECRET,
      scope: "openid profile w_member_social",
    },
    THREADS: {
      auth: "https://threads.net/oauth/authorize",
      token: "https://graph.threads.net/oauth/access_token",
      client: values.THREADS_APP_ID,
      secret: values.THREADS_APP_SECRET,
      scope:
        "threads_basic,threads_content_publish,threads_manage_insights,threads_read_replies,threads_manage_replies",
    },
    TIKTOK: {
      auth: "https://www.tiktok.com/v2/auth/authorize/",
      token: "https://open.tiktokapis.com/v2/oauth/token/",
      client: values.TIKTOK_CLIENT_KEY,
      secret: values.TIKTOK_CLIENT_SECRET,
      scope: "user.info.basic,video.upload,video.list",
    },
  };
  const config = configs[platform === "INSTAGRAM" ? "FACEBOOK" : platform];
  if (!config?.client || !config.secret)
    throw new DomainError(
      "CONFIGURATION_REQUIRED",
      `Renseignez les identifiants OAuth ${platform} dans Réglages → Identifiants des applications.`,
    );
  return { ...config, redirect: redirects };
};
export async function getConnectUrl(
  platformValue: unknown,
  profileId = "default",
  accessLevelValue: unknown = "publish",
) {
  const platform = platformSchema.parse(platformValue);
  const accessLevel = z
    .enum(["basic", "publish", "full"])
    .parse(accessLevelValue);
  const cfg = await oauthConfig(platform, accessLevel);
  await db().profile.findUniqueOrThrow({ where: { id: profileId } });
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  await db().oAuthState.create({
    data: {
      id: createHash("sha256").update(state).digest("hex"),
      platform,
      profileId,
      verifierEnc: encryptToken(
        verifier,
        required("TOKEN_ENC_KEY"),
        `oauth:${platform}`,
      ),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    },
  });
  const url = new URL(cfg.auth);
  const params: Remote = {
    response_type: "code",
    redirect_uri: cfg.redirect,
    scope: cfg.scope,
    state,
    [platform === "TIKTOK" ? "client_key" : "client_id"]: cfg.client,
  };
  if (platform === "TIKTOK")
    Object.assign(params, {
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
  if (platform === "YOUTUBE")
    Object.assign(params, { access_type: "offline", prompt: "consent" });
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, String(value));
  return { url: url.toString() };
}
async function tokenRequest(url: string, params: Record<string, string>) {
  const r = await request(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!r.ok) throw new DomainError("OAUTH_EXCHANGE_FAILED");
  const body = await r.json();
  if (body.error) throw new DomainError("OAUTH_EXCHANGE_FAILED");
  return body;
}
export async function oauthCallback(
  platformValue: string,
  state: string,
  code: string,
) {
  const platform = platformSchema.parse(platformValue.toUpperCase());
  const cfg = await oauthConfig(platform);
  const digest = createHash("sha256").update(state).digest("hex");
  const saved = await db().$transaction(async (tx) => {
    const found = await tx.oAuthState.findUnique({ where: { id: digest } });
    if (!found || found.platform !== platform || found.expiresAt < new Date())
      throw new DomainError("INVALID_OAUTH_STATE");
    const deleted = await tx.oAuthState.deleteMany({ where: { id: digest } });
    if (deleted.count !== 1) throw new DomainError("INVALID_OAUTH_STATE");
    return found;
  });
  const data: Record<string, string> = {
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirect,
    client_id: cfg.client,
    client_secret: cfg.secret,
  };
  if (platform === "TIKTOK") {
    delete data.client_id;
    data.client_key = cfg.client;
    data.code_verifier = decryptToken(
      saved.verifierEnc!,
      required("TOKEN_ENC_KEY"),
      `oauth:${platform}`,
    );
  }
  let tokens = ["FACEBOOK", "INSTAGRAM"].includes(platform)
    ? await graph(`oauth/access_token?${new URLSearchParams(data)}`, "")
    : await tokenRequest(cfg.token, data);
  if (tokens.data) tokens = tokens.data;
  if (platform === "THREADS")
    tokens = await api(
      `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(cfg.secret)}&access_token=${encodeURIComponent(tokens.access_token)}`,
    );
  if (["FACEBOOK", "INSTAGRAM"].includes(platform)) {
    const long = await graph(
      `oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(cfg.client)}&client_secret=${encodeURIComponent(cfg.secret)}&fb_exchange_token=${encodeURIComponent(tokens.access_token)}`,
      "",
    );
    const pages = await graph(
      platform === "INSTAGRAM"
        ? "me/accounts?fields=id,name,access_token,instagram_business_account{id,username}"
        : "me/accounts?fields=id,name,access_token",
      long.access_token,
    );
    if (!pages.data?.length) throw new DomainError("NO_FACEBOOK_PAGES");
    if (
      platform === "INSTAGRAM" &&
      !pages.data.some((page: Remote) => page.instagram_business_account?.id)
    ) {
      throw new DomainError("NO_INSTAGRAM_ACCOUNT");
    }
    const results = [];
    for (const page of pages.data ?? []) {
      results.push(
        await storeAccount(
          "FACEBOOK",
          saved.profileId,
          page.id,
          page.name,
          page.access_token,
          undefined,
          undefined,
          { pageId: page.id },
        ),
      );
      if (page.instagram_business_account)
        results.push(
          await storeAccount(
            "INSTAGRAM",
            saved.profileId,
            page.instagram_business_account.id,
            page.instagram_business_account.username,
            page.access_token,
            undefined,
            undefined,
            { pageId: page.id },
          ),
        );
    }
    return results;
  }
  let identity: Remote;
  if (platform === "YOUTUBE") {
    const r = await api(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      tokens.access_token,
    );
    identity = { id: r.items?.[0]?.id, name: r.items?.[0]?.snippet?.title };
  } else if (platform === "LINKEDIN") {
    const r = await api(
      "https://api.linkedin.com/v2/userinfo",
      tokens.access_token,
    );
    identity = { id: `urn:li:person:${r.sub}`, name: r.name };
  } else if (platform === "THREADS") {
    identity = await api(
      "https://graph.threads.net/v1.0/me?fields=id,username",
      tokens.access_token,
    );
    identity.name = identity.username;
  } else {
    identity = { id: tokens.open_id, name: tokens.open_id };
  }
  return [
    await storeAccount(
      platform,
      saved.profileId,
      identity.id,
      identity.name,
      tokens.access_token,
      tokens.refresh_token,
      tokens.expires_in,
    ),
  ];
}
export async function credentials(
  id: string,
  refreshBeforeMs = 120_000,
): Promise<{
  account: Awaited<ReturnType<typeof getAccount>>;
  credentials: Credentials;
}> {
  let a = await db().account.findUniqueOrThrow({ where: { id } });
  if (a.status !== "CONNECTED" || !a.tokenEnc)
    throw new DomainError("ACCOUNT_DISCONNECTED");
  let token = decryptToken(
    a.tokenEnc,
    required("TOKEN_ENC_KEY"),
    `${id}:access`,
  );
  let refresh = a.refreshTokenEnc
    ? decryptToken(
        a.refreshTokenEnc,
        required("TOKEN_ENC_KEY"),
        `${id}:refresh`,
      )
    : undefined;
  if (
    a.tokenExpiresAt &&
    a.tokenExpiresAt.getTime() <= Date.now() + refreshBeforeMs
  ) {
    if (!refresh && a.platform !== "THREADS") {
      await db().account.update({ where: { id }, data: { status: "EXPIRED" } });
      throw new DomainError("ACCOUNT_EXPIRED", "Reconnectez ce compte.");
    }
    let r: Remote;
    if (a.platform === "THREADS")
      r = await api(
        `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(token)}`,
      );
    else if (a.platform === "BLUESKY")
      r = await bsky(
        "com.atproto.server.refreshSession",
        refresh,
        {},
        (a.meta as Remote).pds,
      );
    else {
      const cfg = await oauthConfig(a.platform);
      r = await tokenRequest(cfg.token, {
        grant_type: "refresh_token",
        refresh_token: refresh!,
        [a.platform === "TIKTOK" ? "client_key" : "client_id"]: cfg.client,
        client_secret: cfg.secret,
      });
    }
    token = r.access_token ?? r.accessJwt;
    refresh = r.refresh_token ?? r.refreshJwt ?? refresh;
    await storeAccount(
      a.platform,
      a.profileId,
      a.externalId,
      a.username,
      token,
      refresh,
      r.expires_in ?? 3600,
      a.meta as Remote,
    );
    a = await db().account.findUniqueOrThrow({ where: { id } });
  }
  return {
    account: await getAccount(id),
    credentials: {
      token,
      refreshToken: refresh,
      externalId: a.externalId,
      meta: a.meta as Remote,
    },
  };
}
export async function getAdapter(id: string): Promise<PlatformAdapter> {
  const { account: a, credentials: c } = await credentials(id);
  if (a.platform === "TELEGRAM") return telegramAdapter(c);
  if (a.platform === "BLUESKY") return blueskyAdapter(c);
  if (a.platform === "YOUTUBE") return youtubeAdapter(c);
  if (a.platform === "TIKTOK") return tiktokAdapter(c);
  if (a.platform === "LINKEDIN") return linkedinAdapter(c);
  return metaAdapter(a.platform, c);
}
