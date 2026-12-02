"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { useOps, call, ActionButton } from "./operations";
type Data = Record<string, any>;
export function Inbox({
  conversations,
  accounts,
}: {
  conversations: Data[];
  accounts: Data[];
}) {
  const { run, busy, completed } = useOps();
  const router = useRouter();
  const requestVersion = useRef(0);
  const activeId = useRef<string | undefined>(undefined);
  const [selected, setSelected] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [templates, setTemplates] = useState<Data[]>([]);
  const [template, setTemplate] = useState("");
  const [parameters, setParameters] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (
      completed?.operation !== "send_message" ||
      completed.input.conversationId !== activeId.current
    )
      return;
    setMessage("");
    setTemplate("");
    setParameters({});
    void open(activeId.current!);
  }, [completed]);
  async function open(id: string) {
    const version = ++requestVersion.current;
    if (activeId.current !== id) {
      setSelected(null);
      setMessage("");
      setParameters({});
      setTemplates([]);
      setTemplate("");
    }
    activeId.current = id;
    try {
      setError("");
      const conversation = await call("get_conversation", { id });
      if (version !== requestVersion.current) return;
      setSelected(conversation);
      setTemplate("");
      setTemplates([]);
      await call("mark_conversation_read", { id });
      if (version !== requestVersion.current) return;
      router.refresh();
      if (conversation.account.platform === "WHATSAPP") {
        const r = await call("list_whatsapp_templates", {
          accountId: conversation.accountId,
        });
        if (version !== requestVersion.current) return;
        setTemplates(
          (r.data ?? []).filter((t: Data) => t.status === "APPROVED"),
        );
      }
    } catch (e) {
      if (version === requestVersion.current) setError((e as Error).message);
    }
  }
  const templateValue = templates.find(
    (t) => `${t.name}|${t.language}` === template,
  );
  const parameterFields = (templateValue?.components ?? [])
    .filter((c: Data) => ["HEADER", "BODY"].includes(c.type) && c.text)
    .flatMap((c: Data) =>
      [...new Set(String(c.text).match(/\{\{\d+\}\}/g) ?? [])].map((value) => ({
        key: `${c.type}:${String(value).replace(/\D/g, "")}`,
        component: c.type,
        index: Number(String(value).replace(/\D/g, "")),
      })),
    )
    .sort((a: Data, b: Data) => a.index - b.index);
  const templateComponents = [
    ...new Set(parameterFields.map((p: Data) => p.component)),
  ].map((type) => ({
    type: String(type).toLowerCase(),
    parameters: parameterFields
      .filter((p: Data) => p.component === type)
      .map((p: Data) => ({ type: "text", text: parameters[p.key] ?? "" })),
  }));
  const windowOpen =
    selected?.windowExpiresAt &&
    new Date(selected.windowExpiresAt) > new Date();
  return (
    <>
      <div className="feature-toolbar">
        {accounts
          .filter((a) =>
            ["FACEBOOK", "INSTAGRAM", "TELEGRAM"].includes(a.platform),
          )
          .map((a) => (
            <ActionButton
              key={a.id}
              operation="sync_conversations"
              input={{ accountId: a.id }}
              label={`Synchroniser ${a.username}`}
            />
          ))}
        <Input
          aria-label="Rechercher une conversation"
          placeholder="Rechercher un contact"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="inbox-layout">
        <section className="panel conversation-list">
          <h2>Conversations</h2>
          {conversations
            .filter((c) =>
              c.contact.name.toLowerCase().includes(query.toLowerCase()),
            )
            .map((c) => (
              <button
                className={
                  selected?.id === c.id
                    ? "conversation-row selected"
                    : "conversation-row"
                }
                key={c.id}
                onClick={() => void open(c.id)}
              >
                <strong>{c.contact.name}</strong>
                <span>
                  {c.account.platform} · {c.account.username}
                </span>
                <small>{c.unread ? `${c.unread} non lu(s)` : "Lu"}</small>
              </button>
            ))}
          {!conversations.length && (
            <p className="empty-copy">Aucune conversation synchronisée.</p>
          )}
        </section>
        <section className="panel conversation-detail">
          {selected ? (
            <>
              <h2>{selected.contact.name}</h2>
              <p className="section-description">
                {selected.account.platform} ·{" "}
                {windowOpen
                  ? "Fenêtre de réponse ouverte"
                  : selected.account.platform === "TELEGRAM"
                    ? "Messagerie du bot"
                    : "Fenêtre de 24 h fermée"}
              </p>
              <div className="messages">
                {selected.messages.map((m: Data) => (
                  <article
                    className={
                      m.direction === "OUT" ? "message outgoing" : "message"
                    }
                    key={m.id}
                  >
                    <p>{m.text}</p>
                    <small>
                      {new Date(m.sentAt).toLocaleString("fr")} ·{" "}
                      {m.deliveryStatus}
                    </small>
                  </article>
                ))}
              </div>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="reply-message">Votre réponse</FieldLabel>
                  <Textarea
                    id="reply-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={4}
                  />
                </Field>
                {selected.account.platform === "WHATSAPP" && (
                  <Field>
                    <FieldLabel htmlFor="wa-template">
                      Template WhatsApp approuvé
                    </FieldLabel>
                    <select
                      id="wa-template"
                      className="native-select"
                      value={template}
                      onChange={(e) => setTemplate(e.target.value)}
                    >
                      <option value="">
                        Texte libre (fenêtre ouverte uniquement)
                      </option>
                      {templates.map((t) => (
                        <option
                          key={`${t.name}:${t.language}`}
                          value={`${t.name}|${t.language}`}
                        >
                          {t.name} · {t.language}
                        </option>
                      ))}
                    </select>
                    {parameterFields.map((p: Data) => (
                      <Field key={p.key}>
                        <FieldLabel htmlFor={`wa-param-${p.key}`}>
                          {p.component === "BODY" ? "Texte" : "En-tête"} ·
                          paramètre {p.index}
                        </FieldLabel>
                        <Input
                          id={`wa-param-${p.key}`}
                          value={parameters[p.key] ?? ""}
                          onChange={(e) =>
                            setParameters((s) => ({
                              ...s,
                              [p.key]: e.target.value,
                            }))
                          }
                        />
                      </Field>
                    ))}
                  </Field>
                )}
              </FieldGroup>
              <div className="button-row">
                <Button
                  disabled={
                    busy ||
                    (!message && !templateValue) ||
                    parameterFields.some((p: Data) => !parameters[p.key])
                  }
                  onClick={() =>
                    void run("send_message", {
                      conversationId: selected.id,
                      text: message || `Template ${templateValue?.name}`,
                      template: templateValue
                        ? {
                            name: templateValue.name,
                            language: { code: templateValue.language },
                            ...(templateComponents.length
                              ? { components: templateComponents }
                              : {}),
                          }
                        : undefined,
                    })
                  }
                >
                  Vérifier la réponse
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void open(selected.id)}
                >
                  Actualiser
                </Button>
              </div>
            </>
          ) : (
            <p className="empty-copy">
              Sélectionnez une conversation pour lire les messages et répondre.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
