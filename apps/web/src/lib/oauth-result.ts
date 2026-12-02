import { DomainError, RemoteError } from "@socialplug/core";

const messages = {
  AUTHORIZATION_DENIED: "L’autorisation a été annulée ou refusée. Relancez la connexion pour autoriser le compte souhaité.",
  INVALID_OAUTH_STATE: "Cette autorisation a expiré ou a déjà été utilisée. Relancez la connexion depuis Comptes sociaux.",
  NO_FACEBOOK_PAGES: "Meta ne propose aucune Page Facebook accessible. Vérifiez les Pages autorisées et les droits du profil Facebook utilisé, puis relancez la connexion.",
  NO_INSTAGRAM_ACCOUNT: "Aucun compte Instagram professionnel lié aux Pages autorisées n’a été trouvé. Vérifiez la liaison entre votre compte Instagram et votre Page Facebook, puis relancez la connexion.",
  CONFIGURATION_REQUIRED: "Les identifiants de cette application sont incomplets. Vérifiez Identifiants des applications avant de réessayer.",
  CONFIGURATION_UNREADABLE: "Les identifiants de cette application ne peuvent pas être lus. Vérifiez sa configuration dans Identifiants des applications.",
  PROVIDER_REJECTED: "Le réseau a refusé la connexion. Vérifiez les autorisations de l’application et son adresse de retour, puis relancez la connexion.",
  PROVIDER_UNAVAILABLE: "Le réseau est momentanément inaccessible. Réessayez la connexion dans quelques instants.",
  RATE_LIMITED: "Le réseau limite temporairement les demandes. Patientez avant de relancer la connexion.",
  OAUTH_EXCHANGE_FAILED: "Le réseau n’a pas accepté cette autorisation. Relancez la connexion depuis Comptes sociaux.",
  CONNECTION_FAILED: "La connexion n’a pas pu être terminée. Relancez-la depuis Comptes sociaux.",
};

export function oauthFailureReason(error: unknown): keyof typeof messages {
  if (error instanceof RemoteError && error.status === 0) return "PROVIDER_UNAVAILABLE";
  return error instanceof DomainError && Object.hasOwn(messages, error.code)
    ? error.code as keyof typeof messages
    : "CONNECTION_FAILED";
}

export function oauthFailureMessage(reason: unknown): string {
  return typeof reason === "string" && Object.hasOwn(messages, reason)
    ? messages[reason as keyof typeof messages]
    : messages.CONNECTION_FAILED;
}
