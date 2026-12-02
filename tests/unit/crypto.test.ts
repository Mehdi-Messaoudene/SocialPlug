import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { encryptToken, decryptToken } from "../../packages/shared/src/crypto";
import { assertSessionConnection } from "../../packages/shared/src/index";
describe("jetons cloud chiffrés", () => {
  const key = randomBytes(32).toString("hex");
  it("préserve Unicode et utilise des IV différents", () => {
    const a = encryptToken("secret-é-🔑", key, "account:access");
    expect(a).not.toContain("secret");
    expect(decryptToken(a, key, "account:access")).toBe("secret-é-🔑");
    expect(encryptToken("secret-é-🔑", key, "account:access")).not.toBe(a);
  });
  it("rejette clé différente, compte différent, tag ou texte altéré", () => {
    const encrypted = encryptToken("secret", key, "a:access");
    expect(() =>
      decryptToken(encrypted, randomBytes(32).toString("hex"), "a:access"),
    ).toThrow();
    expect(() => decryptToken(encrypted, key, "b:access")).toThrow();
    expect(() => decryptToken(encrypted, key, "a:refresh")).toThrow();
    const parsed = JSON.parse(encrypted);
    parsed.tag = "00".repeat(16);
    expect(() =>
      decryptToken(JSON.stringify(parsed), key, "a:access"),
    ).toThrow();
    parsed.v = 2;
    expect(() =>
      decryptToken(JSON.stringify(parsed), key, "a:access"),
    ).toThrow();
    expect(() => encryptToken("s", "short", "a")).toThrow();
  });
});
describe("pg-boss", () => {
  it("refuse le pooler transaction, accepte direct/session", () => {
    expect(() =>
      assertSessionConnection("postgresql://u:p@local:6543/db"),
    ).toThrow();
    expect(() =>
      assertSessionConnection("postgresql://u:p@local/db?pgbouncer=true"),
    ).toThrow();
    expect(() => assertSessionConnection("https://local/db")).toThrow();
    expect(() =>
      assertSessionConnection("postgresql://u:p@local:5432/db"),
    ).not.toThrow();
  });
});
