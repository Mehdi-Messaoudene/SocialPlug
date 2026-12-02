export const integrationGroupIds = [
  "meta",
  "youtube",
  "linkedin",
  "threads",
  "tiktok",
  "storage",
  "relay",
] as const;
export type IntegrationGroupId = (typeof integrationGroupIds)[number];
export interface IntegrationField {
  key: string;
  label: string;
  secret?: boolean;
  url?: boolean;
  required?: boolean;
  defaultValue?: string;
}
export const integrationDefinitions: Record<
  IntegrationGroupId,
  { label: string; description: string; fields: IntegrationField[] }
> = {
  meta: {
    label: "Meta · Facebook et Instagram",
    description:
      "Identifiants de votre application Meta, communs aux connexions Facebook et Instagram.",
    fields: [
      { key: "META_APP_ID", label: "ID de l’application Meta", required: true },
      {
        key: "META_APP_SECRET",
        label: "Secret de l’application Meta",
        secret: true,
        required: true,
      },
    ],
  },
  youtube: {
    label: "YouTube · Google",
    description:
      "Client OAuth créé dans votre projet Google pour autoriser votre chaîne YouTube.",
    fields: [
      { key: "GOOGLE_CLIENT_ID", label: "ID client Google", required: true },
      {
        key: "GOOGLE_CLIENT_SECRET",
        label: "Secret client Google",
        secret: true,
        required: true,
      },
    ],
  },
  linkedin: {
    label: "LinkedIn",
    description: "Identifiants OAuth de votre application LinkedIn.",
    fields: [
      {
        key: "LINKEDIN_CLIENT_ID",
        label: "ID client LinkedIn",
        required: true,
      },
      {
        key: "LINKEDIN_CLIENT_SECRET",
        label: "Secret client LinkedIn",
        secret: true,
        required: true,
      },
    ],
  },
  threads: {
    label: "Threads",
    description:
      "Application Threads et adresse de retour fournie par votre relais public.",
    fields: [
      {
        key: "THREADS_APP_ID",
        label: "ID de l’application Threads",
        required: true,
      },
      {
        key: "THREADS_APP_SECRET",
        label: "Secret de l’application Threads",
        secret: true,
        required: true,
      },
    ],
  },
  tiktok: {
    label: "TikTok",
    description:
      "Clés de votre application TikTok. Le connecteur livre des brouillons à valider dans TikTok.",
    fields: [
      { key: "TIKTOK_CLIENT_KEY", label: "Clé client TikTok", required: true },
      {
        key: "TIKTOK_CLIENT_SECRET",
        label: "Secret client TikTok",
        secret: true,
        required: true,
      },
    ],
  },
  storage: {
    label: "Stockage des médias · Supabase",
    description:
      "Stockage privé des copies temporaires de médias. Les originaux restent sur ce PC.",
    fields: [
      {
        key: "SUPABASE_URL",
        label: "URL du projet Supabase",
        url: true,
        required: true,
      },
      {
        key: "SUPABASE_SERVICE_KEY",
        label: "Clé de service Supabase",
        secret: true,
        required: true,
      },
      {
        key: "SUPABASE_MEDIA_BUCKET",
        label: "Nom du bucket privé",
        defaultValue: "media",
      },
    ],
  },
  relay: {
    label: "Relais public",
    description:
      "Adresse HTTPS de votre relais Cloudflare déjà déployé, utilisé pour les retours Threads et TikTok.",
    fields: [
      {
        key: "RELAY_URL",
        label: "Adresse du relais",
        url: true,
        required: true,
      },
    ],
  },
};
export interface IntegrationStatus {
  id: IntegrationGroupId;
  source: "database" | "environment" | "empty";
  ready: boolean;
  fields: Record<string, { configured: boolean; value?: string }>;
  redirectUrls: string[];
  error?: string;
}
