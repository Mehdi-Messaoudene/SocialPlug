import { DomainError, oauthCallback } from "@socialplug/core";
import { oauthFailureReason } from "@/lib/oauth-result";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ platform: string }> },
) {
  const url = new URL(request.url);
  const { platform } = await params;
  const target = new URL(
    "/settings",
    process.env.APP_ORIGIN ?? "http://127.0.0.1:3000",
  );
  try {
    if (url.searchParams.has("error")) throw new DomainError("AUTHORIZATION_DENIED");
    await oauthCallback(
      platform,
      url.searchParams.get("state") ?? "",
      url.searchParams.get("code") ?? "",
    );
    target.searchParams.set("connection", "success");
  } catch (error) {
    target.searchParams.set("connection", "failed");
    target.searchParams.set("reason", oauthFailureReason(error));
  }
  return Response.redirect(target, 303);
}
