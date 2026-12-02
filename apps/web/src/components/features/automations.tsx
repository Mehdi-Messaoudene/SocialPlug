"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useOps, ActionButton, call } from "./operations";
type Data = Record<string, any>;
export function Automations({
  accounts,
  rules,
  welcome,
  broadcasts,
  sequences,
  runs,
  contacts,
}: {
  accounts: Data[];
  rules: Data[];
  welcome: Data[];
  broadcasts: Data[];
  sequences: Data[];
  runs: Data[];
  contacts: Data[];
}) {
  const { run, busy } = useOps();
  const [accountId, setAccount] = useState(accounts[0]?.id ?? "");
  const [editing, setEditing] = useState("");
  const [keywords, setKeywords] = useState("");
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState("");
  const [publicReply, setPublicReply] = useState("");
  const [buttonUrl, setButtonUrl] = useState("");
  const [postScope, setPostScope] = useState("");
  const [linkedSequence, setLinkedSequence] = useState("");
  const [tag, setTag] = useState("");
  const [lastDays, setLastDays] = useState(30);
  const [audience, setAudience] = useState<Data | null>(null);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("MANUAL");
  const [steps, setSteps] = useState([{ delayMinutes: 60, message: "" }]);
  const [recipientReport, setReport] = useState<Data[]>([]);
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const selector = (
    <Field>
      <FieldLabel htmlFor="automation-account">Compte</FieldLabel>
      <select
        id="automation-account"
        className="native-select"
        value={accountId}
        onChange={(e) => {
          setAccount(e.target.value);
          setEditing("");
        }}
      >
        <option value="">Choisir un compte</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.username} · {a.platform}
          </option>
        ))}
      </select>
    </Field>
  );
  const activation = (kind: string, item: Data) => (
    <div className="button-row">
      {item.status === "ACTIVE" ? (
        <ActionButton
          operation="pause_automation"
          input={{ kind, id: item.id }}
          label="Mettre en pause"
        />
      ) : (
        <ActionButton
          operation="activate_automation"
          input={{ kind, id: item.id }}
          label="Vérifier et activer"
        />
      )}
    </div>
  );
  return (
    <Tabs defaultValue="comment" onValueChange={() => setEditing("")}>
      <TabsList className="feature-tabs">
        <TabsTrigger value="comment">Mot-clé → DM</TabsTrigger>
        <TabsTrigger value="welcome">Accueil DM</TabsTrigger>
        <TabsTrigger value="broadcast">Diffusions</TabsTrigger>
        <TabsTrigger value="sequence">Séquences</TabsTrigger>
        <TabsTrigger value="log">Journal</TabsTrigger>
      </TabsList>
      <TabsContent value="comment">
        <div className="feature-columns">
          <section className="panel">
            <h2>{editing ? "Modifier la règle" : "Créer une règle"}</h2>
            <p className="section-description">
              Instagram / Facebook. L’activation exige une confirmation.
            </p>
            <FieldGroup className="feature-form">
              {selector}
              <Field>
                <FieldLabel htmlFor="keywords">
                  Mots-clés (séparés par des virgules)
                </FieldLabel>
                <Input
                  id="keywords"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-post">
                  Publication ciblée (identifiant réseau, facultatif)
                </FieldLabel>
                <Input
                  id="rule-post"
                  value={postScope}
                  onChange={(e) => setPostScope(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-message">Message privé</FieldLabel>
                <Textarea
                  id="rule-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-public">
                  Réponse publique (facultatif)
                </FieldLabel>
                <Input
                  id="rule-public"
                  value={publicReply}
                  onChange={(e) => setPublicReply(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-url">
                  Lien à envoyer (facultatif)
                </FieldLabel>
                <Input
                  id="rule-url"
                  type="url"
                  value={buttonUrl}
                  onChange={(e) => setButtonUrl(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>Séquence de relance</FieldLabel>
                <select
                  className="native-select"
                  aria-label="Séquence de relance"
                  value={linkedSequence}
                  onChange={(e) => setLinkedSequence(e.target.value)}
                >
                  <option value="">Sans séquence</option>
                  {sequences
                    .filter((s) => s.accountId === accountId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </Field>
            </FieldGroup>
            <Button
              disabled={busy || !accountId || !message || !keywords}
              onClick={() =>
                void run(
                  editing
                    ? "update_comment_automation"
                    : "create_comment_automation",
                  {
                    id: editing || undefined,
                    accountId,
                    keywords: keywords
                      .split(",")
                      .map((k) => k.trim())
                      .filter(Boolean),
                    dmMessage: message,
                    publicReply: publicReply || undefined,
                    buttonUrl: buttonUrl || undefined,
                    postScope: postScope || null,
                    sequenceId: linkedSequence || undefined,
                  },
                )
              }
            >
              Enregistrer en pause
            </Button>
          </section>
          <section className="panel">
            <h2>Règles</h2>
            {rules.map((r) => (
              <article className="automation-row" key={r.id}>
                <strong>{r.keywords.join(", ")}</strong>
                <p>{r.dmMessage}</p>
                <small>{r.status}</small>
                {activation("comment", r)}
                <div className="button-row">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(r.id);
                      setAccount(r.accountId);
                      setKeywords(r.keywords.join(", "));
                      setMessage(r.dmMessage);
                      setPublicReply(r.publicReply ?? "");
                      setButtonUrl(r.buttonUrl ?? "");
                      setPostScope(r.postScope ?? "");
                      setLinkedSequence(r.sequenceId ?? "");
                    }}
                  >
                    Modifier
                  </Button>
                  <ActionButton
                    operation="delete_comment_automation"
                    input={{ id: r.id }}
                    label="Supprimer"
                  />
                </div>
              </article>
            ))}
            {!rules.length && (
              <p className="empty-copy">Aucune règle enregistrée.</p>
            )}
          </section>
        </div>
      </TabsContent>
      <TabsContent value="welcome">
        <section className="panel">
          <h2>Accueil des nouveaux DM</h2>
          <FieldGroup className="feature-form">
            {selector}
            <Field>
              <FieldLabel htmlFor="welcome-text">Message d’accueil</FieldLabel>
              <Textarea
                id="welcome-text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="welcome-question">
                Question de qualification (facultatif)
              </FieldLabel>
              <Input
                id="welcome-question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <Button
            disabled={busy || !accountId || !message}
            onClick={() =>
              void run("create_welcome_rule", {
                accountId,
                message,
                qualifyingQuestion: question || undefined,
              })
            }
          >
            Enregistrer en pause
          </Button>
          {welcome.map((r) => (
            <article className="automation-row" key={r.id}>
              <strong>
                {accounts.find((a) => a.id === r.accountId)?.username}
              </strong>
              <p>{r.message}</p>
              <small>{r.status}</small>
              {activation("welcome", r)}
            </article>
          ))}
        </section>
      </TabsContent>
      <TabsContent value="broadcast">
        <div className="feature-columns">
          <section className="panel">
            <h2>Préparer une diffusion</h2>
            <FieldGroup className="feature-form">
              {selector}
              <Field>
                <FieldLabel htmlFor="broadcast-tag">
                  Tag du contact (facultatif)
                </FieldLabel>
                <Input
                  id="broadcast-tag"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="broadcast-days">
                  Dernier message depuis moins de (jours)
                </FieldLabel>
                <Input
                  id="broadcast-days"
                  type="number"
                  min={1}
                  value={lastDays}
                  onChange={(e) => setLastDays(Number(e.target.value))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="broadcast-text">Message</FieldLabel>
                <Textarea
                  id="broadcast-text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </Field>
            </FieldGroup>
            <div className="button-row">
              <Button
                variant="outline"
                disabled={!accountId || busy}
                onClick={async () => {
                  const result = await run("preview_broadcast_audience", {
                    accountId,
                    filter: { tag: tag || undefined, lastDays },
                  });
                  if (result) setAudience(result);
                }}
              >
                Calculer l’audience
              </Button>
              <Button
                disabled={!accountId || !message || busy}
                onClick={() =>
                  void run("create_broadcast", {
                    accountId,
                    message,
                    audienceFilter: { ...(tag ? { tag } : {}), lastDays },
                  })
                }
              >
                Enregistrer le brouillon
              </Button>
            </div>
            {audience && (
              <p className="section-spaced">
                {audience.eligible} admissibles · {audience.excluded} exclus ·{" "}
                {audience.total} contacts. Fenêtres Meta contrôlées de nouveau
                au moment de l’envoi.
              </p>
            )}
          </section>
          <section className="panel">
            <h2>Diffusions</h2>
            {broadcasts.map((b) => (
              <article className="automation-row" key={b.id}>
                <p>{b.message}</p>
                <small>
                  {b.status} · {b._count.recipients} destinataires
                </small>
                <div className="button-row">
                  {b.status === "DRAFT" && (
                    <ActionButton
                      operation="send_broadcast"
                      input={{ id: b.id }}
                      label="Vérifier et lancer"
                    />
                  )}
                  {b.status === "QUEUED" && (
                    <ActionButton
                      operation="cancel_broadcast"
                      input={{ id: b.id }}
                      label="Annuler"
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () =>
                      setReport(
                        await call("get_broadcast_recipients", { id: b.id }),
                      )
                    }
                  >
                    Destinataires
                  </Button>
                </div>
              </article>
            ))}
            {recipientReport.map((r) => (
              <p key={r.id}>
                {r.contact.name} · {r.status} {r.error ?? ""}
              </p>
            ))}
            {!broadcasts.length && (
              <p className="empty-copy">Aucune diffusion.</p>
            )}
          </section>
        </div>
      </TabsContent>
      <TabsContent value="sequence">
        <div className="feature-columns">
          <section className="panel">
            <h2>{editing ? "Modifier une séquence" : "Créer une séquence"}</h2>
            <FieldGroup className="feature-form">
              {selector}
              <Field>
                <FieldLabel htmlFor="sequence-name">Nom</FieldLabel>
                <Input
                  id="sequence-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>Déclencheur</FieldLabel>
                <select
                  className="native-select"
                  aria-label="Déclencheur de séquence"
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value)}
                >
                  <option value="MANUAL">Inscription manuelle</option>
                  <option value="COMMENT">Commentaire mot-clé</option>
                  <option value="NEW_DM">Nouveau DM</option>
                </select>
              </Field>
              {steps.map((step, i) => (
                <Field key={i}>
                  <FieldLabel>
                    Étape {i + 1} · délai en minutes depuis l’étape précédente
                  </FieldLabel>
                  <Input
                    aria-label={`Délai étape ${i + 1}`}
                    type="number"
                    min={0}
                    value={step.delayMinutes}
                    onChange={(e) =>
                      setSteps((s) =>
                        s.map((v, j) =>
                          i === j
                            ? { ...v, delayMinutes: Number(e.target.value) }
                            : v,
                        ),
                      )
                    }
                  />
                  <Textarea
                    aria-label={`Message étape ${i + 1}`}
                    value={step.message}
                    onChange={(e) =>
                      setSteps((s) =>
                        s.map((v, j) =>
                          i === j ? { ...v, message: e.target.value } : v,
                        ),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSteps((s) => s.filter((_, j) => i !== j))}
                  >
                    Retirer l’étape
                  </Button>
                </Field>
              ))}
            </FieldGroup>
            <div className="button-row">
              <Button
                variant="outline"
                onClick={() =>
                  setSteps((s) => [...s, { delayMinutes: 1440, message: "" }])
                }
              >
                Ajouter une étape
              </Button>
              <Button
                disabled={
                  busy ||
                  !accountId ||
                  !name ||
                  !steps.length ||
                  steps.some((s) => !s.message)
                }
                onClick={() =>
                  void run(editing ? "update_sequence" : "create_sequence", {
                    id: editing || undefined,
                    accountId,
                    name,
                    trigger,
                    steps,
                  })
                }
              >
                Enregistrer en pause
              </Button>
            </div>
          </section>
          <section className="panel">
            <h2>Séquences</h2>
            {sequences.map((s) => (
              <article className="automation-row" key={s.id}>
                <strong>{s.name}</strong>
                <p>
                  {s.steps.length} étapes · {s._count.enrollments} inscriptions
                  · {s.status}
                </p>
                {activation("sequence", s)}
                <div className="button-row">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(s.id);
                      setAccount(s.accountId);
                      setName(s.name);
                      setTrigger(s.trigger);
                      setSteps(
                        s.steps.map((v: Data) => ({
                          delayMinutes: v.delayMinutes,
                          message: v.message,
                        })),
                      );
                    }}
                  >
                    Modifier
                  </Button>
                  <ActionButton
                    operation="delete_sequence"
                    input={{ id: s.id }}
                    label="Supprimer"
                  />
                </div>
                <select
                  aria-label={`Contact pour ${s.name}`}
                  className="native-select"
                  value={contactId}
                  onChange={(e) => setContactId(e.target.value)}
                >
                  <option value="">Choisir un contact</option>
                  {contacts
                    .filter((c) => c.accountId === s.accountId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <ActionButton
                  operation="enroll_in_sequence"
                  input={{ sequenceId: s.id, contactId }}
                  label="Inscrire le contact"
                />
              </article>
            ))}
            {!sequences.length && (
              <p className="empty-copy">
                Aucune séquence. Une réponse du contact arrête automatiquement
                sa relance.
              </p>
            )}
          </section>
        </div>
      </TabsContent>
      <TabsContent value="log">
        <section className="panel">
          <h2>Journal des déclenchements</h2>
          {runs.map((r) => (
            <p className="automation-row" key={r.id}>
              {new Date(r.at).toLocaleString("fr")} · {r.result} {r.error ?? ""}
            </p>
          ))}
          {!runs.length && <p className="empty-copy">Aucun déclenchement.</p>}
        </section>
      </TabsContent>
    </Tabs>
  );
}
