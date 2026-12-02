import { describe, it, expect } from "vitest";
import { DomainError, RemoteError } from "../../packages/core/src/domain";
import { oauthFailureMessage, oauthFailureReason } from "../../apps/web/src/lib/oauth-result";

describe("résultat OAuth public", () => {
  it("ne divulgue jamais les messages ou détails reçus du fournisseur", () => {
    const errors = [new Error("private-code-and-token"), new DomainError("private-token", "private-detail"), new RemoteError(400), new RemoteError(0)];
    expect(errors.map(oauthFailureReason)).toEqual(["CONNECTION_FAILED", "CONNECTION_FAILED", "PROVIDER_REJECTED", "PROVIDER_UNAVAILABLE"]);
    for (const error of errors) expect(oauthFailureMessage(oauthFailureReason(error))).not.toContain("private");
    expect(oauthFailureMessage("__proto__")).toBe(oauthFailureMessage(undefined));
  });
  it("distingue les prérequis Meta absents et les autorisations expirées", () => {
    expect(oauthFailureMessage(oauthFailureReason(new DomainError("NO_FACEBOOK_PAGES")))).toContain("aucune Page");
    expect(oauthFailureMessage("NO_INSTAGRAM_ACCOUNT")).toContain("Aucun compte Instagram professionnel");
    expect(oauthFailureMessage("INVALID_OAUTH_STATE")).toContain("expiré");
  });
});
