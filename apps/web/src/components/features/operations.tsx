"use client";
import { createContext, useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
type Data = Record<string, any>;
export async function call(operation: string, input: Data = {}) {
  const response = await fetch("/api/operations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation, input }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Opération impossible.");
  return body.result;
}
const names: Record<string, string> = {
  publish_post: "Programmer / publier",
  send_message: "Envoyer le message",
  reply_to_engagement: "Publier la réponse",
  hide_comment: "Masquer le commentaire",
  delete_comment: "Supprimer le commentaire",
  delete_post: "Supprimer le brouillon",
  unpublish_post: "Retirer la publication",
  activate_automation: "Activer l’automatisation",
  send_broadcast: "Lancer la diffusion",
  create_campaign: "Créer la campagne en pause",
  create_ad_set: "Créer l’ensemble en pause",
  create_ad: "Créer la publicité en pause",
  update_campaign: "Modifier la campagne",
  update_ad_set: "Modifier l’ensemble",
  update_ad: "Modifier la publicité",
  boost_post: "Préparer le boost en pause",
  delete_media: "Supprimer le média",
  delete_profile: "Supprimer le profil",
};
const labels: Record<string, string> = {
  text: "Texte",
  name: "Nom",
  username: "Compte",
  platform: "Réseau",
  scheduledFor: "Date de publication",
  accountId: "Compte",
  conversationId: "Conversation",
  message: "Message",
  dmMessage: "Message privé",
  publicReply: "Réponse publique",
  keywords: "Mots-clés",
  daily_budget: "Budget quotidien (centimes)",
  dailyBudget: "Budget quotidien (centimes)",
  lifetime_budget: "Budget total (centimes)",
  objective: "Objectif",
  status: "État",
  targeting: "Audience",
  postScope: "Publication concernée",
  eligible: "Destinataires admissibles",
  excluded: "Destinataires exclus",
  language: "Langue du template",
  template: "Template WhatsApp",
  buttonUrl: "Lien du bouton",
  qualifyingQuestion: "Question d’accueil",
  delayMinutes: "Délai (minutes)",
  kind: "Type",
  trigger: "Déclencheur",
  steps: "Étapes",
  title: "Titre",
  privacy: "Confidentialité",
  madeForKids: "Contenu pour enfants",
  alt: "Description de l’image",
  data: "Paramètres publicitaires",
  audienceFilter: "Filtres de l’audience",
  filter: "Filtres",
  adAccountId: "Compte publicitaire",
  externalId: "Identifiant du réseau",
  externalPostId: "Identifiant de publication",
  postId: "Publication",
  campaign_id: "Campagne",
  campaignId: "Campagne",
  adset_id: "Ensemble",
  creative: "Création publicitaire",
  object_story_id: "Publication à promouvoir",
  geo_locations: "Zones géographiques",
  countries: "Pays",
  age_min: "Âge minimum",
  age_max: "Âge maximum",
  bid_amount: "Enchère (centimes)",
  billing_event: "Événement facturé",
  optimization_goal: "Optimisation",
};
export function ApprovalSummary({ preview }: { preview: Data }) {
  const state = preview.summary ?? {};
  const details = (value: any, key = "", level = 0): React.ReactNode => {
    if (
      value == null ||
      [
        "id",
        "revision",
        "createdAt",
        "updatedAt",
        "approvedAt",
        "startedAt",
        "tokenEnc",
        "refreshTokenEnc",
        "_checkpoint",
      ].includes(key) ||
      level > 4
    )
      return null;
    if (Array.isArray(value))
      return (
        <div key={key} className="review-field">
          <strong>{labels[key] ?? key}</strong>
          {value.map((v, i) => (
            <div key={i}>
              {typeof v === "object" ? details(v, "", level + 1) : String(v)}
            </div>
          ))}
        </div>
      );
    if (typeof value === "object")
      return (
        <div key={key} className="review-field">
          {key && <strong>{labels[key] ?? key}</strong>}
          {Object.entries(value).map(([k, v]) => details(v, k, level + 1))}
        </div>
      );
    return (
      <p key={key}>
        <strong>{labels[key] ?? key} : </strong>
        {typeof value === "boolean" ? (value ? "Oui" : "Non") : String(value)}
      </p>
    );
  };
  return (
    <div className="approval-summary">
      <h3>{names[preview.operation] ?? "Confirmer l’action"}</h3>
      {state.text && <p className="post-preview">{state.text}</p>}
      {state.targets && (
        <p>
          Comptes :{" "}
          {state.targets
            .map((t: Data) => t.account?.username ?? t.accountId)
            .join(", ")}
        </p>
      )}
      {state.contact && (
        <p>
          Contact : {state.contact.name} · {state.account?.username ?? ""}{" "}
          {state.account?.platform ?? ""}
        </p>
      )}
      {preview.operation === "delete_profile" && <p>Profil : {state.name}</p>}
      {preview.operation === "delete_media" && (
        <p>
          Média : {state.mime} · {Math.round(Number(state.size) / 1024)} Ko
        </p>
      )}
      {preview.operation === "enroll_in_sequence" && details(state)}
      {state.media && <p>{state.media.length} média(s)</p>}
      {state.audience && (
        <p>
          {state.audience.eligible} destinataires admissibles ·{" "}
          {state.audience.excluded} exclus
        </p>
      )}
      {["activate_automation"].includes(preview.operation) && details(state)}
      {details(preview.input)}
      <p className="muted">
        Cette confirmation expire dans 10 minutes et ne peut être utilisée
        qu’une fois.
      </p>
    </div>
  );
}
const OpsContext = createContext<{
  run: (operation: string, input?: Data) => Promise<any>;
  busy: boolean;
  completed?: Data;
}>({ run: async () => {}, busy: false });
export function OperationsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [preview, setPreview] = useState<Data | null>(null);
  const [completed, setCompleted] = useState<Data>();
  async function run(operation: string, input: Data = {}) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await call(operation, input);
      if (result.requiresConfirmation) setPreview(result);
      else {
        setCompleted(
          operation === "confirm_action" && preview
            ? { operation: preview.operation, input: preview.input, result }
            : { operation, input, result },
        );
        setSuccess("Enregistré.");
        router.refresh();
      }
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Opération impossible.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return (
    <OpsContext.Provider value={{ run, busy, completed }}>
      {error && (
        <Alert variant="destructive" className="feature-feedback" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {success && (
        <p className="feature-feedback form-success" role="status">
          {success}
        </p>
      )}
      {children}
      <Dialog
        open={Boolean(preview)}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="review-dialog">
          <DialogHeader>
            <DialogTitle>Vérifier avant de confirmer</DialogTitle>
            <DialogDescription>
              Relisez le contenu, les destinataires et les éventuels budgets.
            </DialogDescription>
          </DialogHeader>
          {preview && <ApprovalSummary preview={preview} />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Annuler
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                const result = await run("confirm_action", {
                  approvalId: preview!.approvalId,
                  confirmation: "CONFIRMER",
                });
                if (result !== undefined) setPreview(null);
              }}
            >
              Confirmer l’action
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </OpsContext.Provider>
  );
}
export const useOps = () => useContext(OpsContext);
export function ActionButton({
  operation,
  input,
  label,
  variant = "outline",
}: {
  operation: string;
  input?: Data;
  label: string;
  variant?: "outline" | "default" | "ghost" | "destructive";
}) {
  const { run, busy } = useOps();
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={busy}
      onClick={() => void run(operation, input)}
    >
      {label}
    </Button>
  );
}
