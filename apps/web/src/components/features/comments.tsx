"use client";
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useOps, ActionButton } from "./operations";
type Data = Record<string, any>;
export function Comments({
  engagement,
  accounts,
}: {
  engagement: Data[];
  accounts: Data[];
}) {
  const { run, busy } = useOps();
  const [handled, setHandled] = useState(false);
  const [texts, setTexts] = useState<Record<string, string>>({});
  return (
    <section className="panel">
      <div className="feature-toolbar">
        <h2>Commentaires et mentions</h2>
        <label>
          <input
            type="checkbox"
            checked={handled}
            onChange={(e) => setHandled(e.target.checked)}
          />{" "}
          Inclure les éléments traités
        </label>
        {accounts
          .filter(
            (a) =>
              !["WHATSAPP", "TELEGRAM", "TIKTOK", "LINKEDIN"].includes(
                a.platform,
              ),
          )
          .map((a) => (
            <ActionButton
              key={a.id}
              operation="sync_engagement"
              input={{ accountId: a.id }}
              label={`Synchroniser ${a.username}`}
            />
          ))}
      </div>
      <div className="engagement-list">
        {engagement
          .filter((e) => handled || !e.handled)
          .map((e) => (
            <article key={e.id}>
              <div className="feature-toolbar">
                <strong>{e.authorHandle || "Contact"}</strong>
                <span className="muted">
                  {e.account.platform} · {e.account.username}
                </span>
                <span>{e.handled ? "Traité" : "À traiter"}</span>
              </div>
              <p className="post-preview">{e.text}</p>
              <Textarea
                aria-label={`Réponse à ${e.authorHandle || "Contact"}`}
                placeholder="Préparer une réponse"
                value={texts[e.id] ?? ""}
                onChange={(v) =>
                  setTexts((t) => ({ ...t, [e.id]: v.target.value }))
                }
              />
              <div className="button-row">
                <Button
                  size="sm"
                  disabled={busy || !texts[e.id]}
                  onClick={() =>
                    void run("reply_to_engagement", {
                      id: e.id,
                      text: texts[e.id],
                    })
                  }
                >
                  Vérifier la réponse
                </Button>
                <ActionButton
                  operation="mark_engagement_handled"
                  input={{ id: e.id }}
                  label="Marquer traité"
                />
                <ActionButton
                  operation="hide_comment"
                  input={{ id: e.id }}
                  label="Masquer"
                />
                <ActionButton
                  operation="delete_comment"
                  input={{ id: e.id }}
                  label="Supprimer"
                />
              </div>
            </article>
          ))}
        {!engagement.some((e) => handled || !e.handled) && (
          <p className="empty-copy">Aucun commentaire à traiter.</p>
        )}
      </div>
    </section>
  );
}
