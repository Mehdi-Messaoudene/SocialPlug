import { z } from "zod";
import { platforms } from "../../shared/src/index";
export type Platform = (typeof platforms)[number];
/** DTO externes non fiables ; les adaptateurs vérifient les champs avant usage. */
export type Remote = Record<string, any>;
export class DomainError extends Error {
  constructor(
    public code: string,
    message = code,
  ) {
    super(message);
  }
}
export class RemoteError extends DomainError {
  constructor(
    public status: number,
    public ambiguous = false,
  ) {
    super(
      ambiguous
        ? "DELIVERY_UNKNOWN"
        : status === 429
          ? "RATE_LIMITED"
          : "PROVIDER_REJECTED",
      ambiguous
        ? "Résultat distant inconnu. Vérifiez le réseau avant toute nouvelle tentative."
        : `Le fournisseur a refusé la requête (HTTP ${status}).`,
    );
  }
}
export const idSchema = z.string().min(1).max(200);
export const platformSchema = z.enum(platforms);
export const jsonObject = z.record(z.string(), z.json());
export const serializable = (value: unknown): any =>
  JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
  );
export const publicView = (value: unknown): any =>
  JSON.parse(
    JSON.stringify(value, (key, v) =>
      [
        "tokenEnc",
        "refreshTokenEnc",
        "passwordHash",
        "verifierEnc",
        "valueEnc",
        "_checkpoint",
      ].includes(key)
        ? undefined
        : typeof v === "bigint"
          ? Number(v)
          : v,
    ),
  );
export const required = (name: string) => {
  const value = process.env[name];
  if (!value)
    throw new DomainError(
      "CONFIGURATION_REQUIRED",
      `Configurer ${name} localement.`,
    );
  return value;
};
export const dateSchema = z.string().datetime({ offset: true });
