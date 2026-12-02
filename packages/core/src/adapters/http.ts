import { RemoteError, type Remote } from "../domain";
export async function request(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new RemoteError(
      0,
      init.method !== undefined && init.method !== "GET",
    );
  }
}
export async function api(
  url: string,
  token?: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  headers: Record<string, string> = {},
): Promise<Remote> {
  const response = await request(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw new RemoteError(
      response.status,
      response.status >= 500 && method !== "GET",
    );
  if (response.status === 204) return {};
  const result = (await response.json()) as Remote;
  if (result.error && result.error.code !== "ok") throw new RemoteError(400);
  return result;
}
export function uploadUrl(value: string, suffixes: string[]) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !suffixes.some(
      (suffix) =>
        url.hostname === suffix || url.hostname.endsWith(`.${suffix}`),
    )
  )
    throw new RemoteError(400);
  return value;
}
export const graphBase = () =>
  `https://graph.facebook.com/${process.env.META_GRAPH_VERSION ?? "v24.0"}`;
export const graph = (
  path: string,
  token: string,
  body?: unknown,
  method?: string,
) => api(`${graphBase()}/${path}`, token, body, method);
