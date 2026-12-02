import { expect, it } from "vitest";
import { toolInputSchema } from "../../packages/core/src/operations";

it("applique publish par défaut au contrat partagé dashboard et MCP", () => {
  expect(
    toolInputSchema("get_connect_url").parse({ platform: "FACEBOOK" }),
  ).toEqual({ platform: "FACEBOOK", accessLevel: "publish" });
});
it.each(["basic", "publish", "full"])(
  "accepte explicitement le niveau %s",
  (accessLevel) => {
    expect(
      toolInputSchema("get_connect_url").parse({
        platform: "INSTAGRAM",
        accessLevel,
      }),
    ).toMatchObject({ accessLevel });
  },
);
it("refuse un niveau inconnu", () => {
  expect(() =>
    toolInputSchema("get_connect_url").parse({
      platform: "FACEBOOK",
      accessLevel: "admin",
    }),
  ).toThrow();
});
