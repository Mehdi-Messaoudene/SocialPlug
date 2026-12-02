"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  integrationDefinitions,
  integrationGroupIds,
  type IntegrationGroupId,
  type IntegrationStatus,
} from "@socialplug/shared/integrations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
export function IntegrationSettings({
  initial,
}: {
  initial: IntegrationStatus[];
}) {
  const router = useRouter();
  const [statuses, setStatuses] = useState(initial);
  const [group, setGroup] = useState<IntegrationGroupId>("meta");
  const makeValues = (id: IntegrationGroupId, data: IntegrationStatus[]) =>
    Object.fromEntries(
      integrationDefinitions[id].fields.map((f) => [
        f.key,
        f.secret
          ? ""
          : (data.find((s) => s.id === id)?.fields[f.key]?.value ??
            f.defaultValue ??
            ""),
      ]),
    );
  const [values, setValues] = useState(() => makeValues("meta", initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const definition = integrationDefinitions[group];
  const status = statuses.find((s) => s.id === group)!;
  async function save(action: "save" | "clear") {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          group,
          ...(action === "save" ? { fields: values } : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error ?? "Enregistrement impossible.");
      setStatuses(body.result);
      setValues(makeValues(group, body.result));
      setConfirmClear(false);
      setSuccess(
        action === "save"
          ? body.result.find((s: IntegrationStatus) => s.id === group)?.ready
            ? "Identifiants enregistrés. Vous pouvez maintenant autoriser le compte ci-dessous."
            : "Configuration enregistrée. Complétez les champs manquants avant d’autoriser le compte."
          : "Identifiants effacés pour cette application.",
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel section-spaced" id="integration-settings">
      <h2>Identifiants des applications</h2>
      <p className="section-description">
        Saisissez ici les clés fournies par vos applications. Elles sont
        chiffrées avant enregistrement. Les secrets enregistrés ne sont jamais
        réaffichés.
      </p>
      <form
        className="feature-form section-spaced"
        onSubmit={(e) => {
          e.preventDefault();
          void save("save");
        }}
      >
        {status.error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{status.error}</AlertDescription>
          </Alert>
        )}
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="integration-group">
              Application à configurer
            </FieldLabel>
            <select
              id="integration-group"
              className="native-select"
              value={group}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value as IntegrationGroupId;
                setGroup(next);
                setValues(makeValues(next, statuses));
                setError("");
                setSuccess("");
              }}
            >
              {integrationGroupIds.map((id) => (
                <option key={id} value={id}>
                  {integrationDefinitions[id].label}
                </option>
              ))}
            </select>
            <FieldDescription>{definition.description}</FieldDescription>
          </Field>
          <div>
            <Badge variant="secondary">
              {status.ready ? "Identifiants renseignés" : "À compléter"}
            </Badge>
            {status.source === "environment" && (
              <p className="section-description">
                Configuration existante détectée. Enregistrez pour la gérer
                depuis cette page.
              </p>
            )}
          </div>
          {definition.fields.map((field) => (
            <Field key={field.key}>
              <FieldLabel htmlFor={`integration-${field.key}`}>
                {field.label}
              </FieldLabel>
              <Input
                id={`integration-${field.key}`}
                type={field.secret ? "password" : field.url ? "url" : "text"}
                autoComplete="off"
                disabled={busy}
                value={values[field.key] ?? ""}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.key]: e.target.value }))
                }
                placeholder={
                  field.secret && status.fields[field.key]?.configured
                    ? "Secret enregistré · laisser vide pour conserver"
                    : field.url
                      ? "https://…"
                      : undefined
                }
              />
              {field.secret && (
                <FieldDescription>
                  {status.fields[field.key]?.configured
                    ? "Secret enregistré. Saisissez une nouvelle valeur pour le remplacer."
                    : "Le secret restera masqué après l’enregistrement."}
                </FieldDescription>
              )}
            </Field>
          ))}
        </FieldGroup>
        {status.redirectUrls.length > 0 && (
          <div className="section-spaced">
            <p>Adresses de retour à autoriser dans votre application :</p>
            {status.redirectUrls.map((url) => (
              <p
                className="section-description"
                key={url}
                style={{ overflowWrap: "anywhere" }}
              >
                {url}
              </p>
            ))}
          </div>
        )}
        {["threads", "tiktok"].includes(group) &&
          !status.redirectUrls.length && (
            <p className="section-description">
              Renseignez aussi l’adresse du relais public pour obtenir l’adresse
              de retour.
            </p>
          )}
        <div className="button-row">
          <Button type="submit" disabled={busy}>
            {busy ? "Enregistrement…" : "Enregistrer les identifiants"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirmClear(true)}
          >
            Effacer cette configuration
          </Button>
        </div>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {success && (
          <p className="form-success" role="status">
            {success}
          </p>
        )}
      </form>
      <Dialog
        open={confirmClear}
        onOpenChange={(open) => {
          if (!busy) setConfirmClear(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Effacer les identifiants ?</DialogTitle>
            <DialogDescription>
              La configuration {definition.label} sera effacée. Il faudra la
              saisir de nouveau pour les prochaines autorisations. Les comptes
              déjà connectés restent gérés dans « Comptes sociaux ».
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmClear(false)}
            >
              Annuler
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void save("clear")}
            >
              Effacer les identifiants
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
