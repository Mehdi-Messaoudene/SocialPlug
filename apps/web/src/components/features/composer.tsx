"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  zonedDateTimeToUtc,
  utcToZonedDateTimeInput,
} from "@socialplug/shared/dates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { useOps } from "./operations";
type Data = Record<string, any>;
export function Composer({
  accounts,
  profiles,
  timezone,
  initial,
}: {
  accounts: Data[];
  profiles: Data[];
  timezone: string;
  initial?: Data;
}) {
  const { run, busy } = useOps();
  const router = useRouter();
  const [postId, setPostId] = useState(initial?.id);
  const [text, setText] = useState(initial?.text ?? "");
  const [profileId, setProfile] = useState(initial?.profileId ?? "default");
  const [selected, setSelected] = useState<string[]>(
    initial?.targets?.map((t: Data) => t.accountId) ?? [],
  );
  const [media, setMedia] = useState<Data[]>(
    initial?.media?.map((m: Data) => m.media) ?? [],
  );
  const [when, setWhen] = useState(() =>
    initial?.scheduledFor
      ? utcToZonedDateTimeInput(
          initial.scheduledFor,
          initial.timezone ?? timezone,
        )
      : "",
  );
  const [zone, setZone] = useState(initial?.timezone ?? timezone);
  const [options, setOptions] = useState<Record<string, Data>>(
    Object.fromEntries(
      (initial?.targets ?? []).map((t: Data) => [
        t.accountId,
        t.platformOptions,
      ]),
    ),
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const updateOption = (accountId: string, key: string, value: unknown) =>
    setOptions((o) => ({
      ...o,
      [accountId]: { ...o[accountId], [key]: value },
    }));
  async function upload(files: FileList | null) {
    if (!files) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const form = new FormData();
        form.set("file", file);
        const r = await fetch("/api/media", { method: "POST", body: form });
        const b = await r.json();
        if (!r.ok) throw new Error(b.error);
        setMedia((m) => [...m, b.result]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import impossible");
    } finally {
      setUploading(false);
    }
  }
  async function save(publish = false, scheduled = false) {
    setError("");
    let scheduledFor: string | undefined;
    let proposedFor: string | undefined;
    try {
      if (when) proposedFor = zonedDateTimeToUtc(when, zone);
      if (scheduled) scheduledFor = zonedDateTimeToUtc(when, zone);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    const result = await run(postId ? "update_post" : "create_post", {
      id: postId,
      profileId,
      text,
      accountIds: selected,
      mediaIds: media.map((m) => m.id),
      timezone: zone,
      proposedFor,
      options,
    });
    if (!result) return;
    setPostId(result.id);
    router.replace(`/composer?id=${result.id}`);
    if (publish)
      await run("publish_post", {
        id: result.id,
        ...(scheduledFor ? { scheduledFor } : {}),
      });
  }
  return (
    <div className="feature-columns">
      <section className="panel">
        <h2>Composer une publication</h2>
        <FieldGroup className="feature-form">
          <Field>
            <FieldLabel htmlFor="profile">Profil</FieldLabel>
            <select
              id="profile"
              className="native-select"
              value={profileId}
              onChange={(e) => {
                setProfile(e.target.value);
                setSelected([]);
              }}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field>
            <FieldLabel>Comptes de destination</FieldLabel>
            <div className="account-choices">
              {accounts
                .filter(
                  (a) =>
                    a.profileId === profileId &&
                    a.status === "CONNECTED" &&
                    a.platform !== "WHATSAPP",
                )
                .map((a) => (
                  <label key={a.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(a.id)}
                      onChange={(e) =>
                        setSelected((s) =>
                          e.target.checked
                            ? [...s, a.id]
                            : s.filter((id) => id !== a.id),
                        )
                      }
                    />
                    {a.username} · {a.platform}
                  </label>
                ))}
              {!accounts.some((a) => a.status === "CONNECTED") && (
                <p className="muted">
                  Connectez un compte dans les réglages. Vous pouvez déjà
                  enregistrer un brouillon.
                </p>
              )}
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="post-text">Texte commun</FieldLabel>
            <Textarea
              id="post-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              maxLength={60000}
            />
            <FieldDescription>{text.length} caractères</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="media-files">Médias</FieldLabel>
            <div
              className="upload-zone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void upload(e.dataTransfer.files);
              }}
            >
              <Input
                id="media-files"
                type="file"
                multiple
                accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm"
                disabled={uploading}
                onChange={(e) => void upload(e.target.files)}
              />
              <p>
                {uploading
                  ? "Import en cours…"
                  : "Déposez vos images ou vidéos ici · 128 Mo maximum par fichier"}
              </p>
            </div>
            <div className="media-chips">
              {media.map((m) => (
                <span key={m.id}>
                  {m.mime} · {Math.round(Number(m.size) / 1024)} Ko{" "}
                  <button
                    type="button"
                    aria-label="Retirer le média"
                    onClick={() =>
                      setMedia((s) => s.filter((v) => v.id !== m.id))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </Field>
          {selected.map((accountId) => {
            const a = accounts.find((a) => a.id === accountId)!;
            return (
              <Field key={accountId}>
                <FieldLabel htmlFor={`variant-${accountId}`}>
                  Variante {a.platform} · {a.username}
                </FieldLabel>
                <Textarea
                  id={`variant-${accountId}`}
                  value={options[accountId]?.text ?? ""}
                  placeholder="Laisser vide pour conserver le texte commun"
                  onChange={(e) =>
                    updateOption(accountId, "text", e.target.value || undefined)
                  }
                />
                {["YOUTUBE", "LINKEDIN"].includes(a.platform) && (
                  <Input
                    placeholder="Titre de la vidéo / du média"
                    aria-label={`Titre ${a.platform}`}
                    value={options[accountId]?.title ?? ""}
                    onChange={(e) =>
                      updateOption(accountId, "title", e.target.value)
                    }
                  />
                )}{" "}
                {a.platform === "YOUTUBE" && (
                  <>
                    <select
                      className="native-select"
                      aria-label="Confidentialité YouTube"
                      value={options[accountId]?.privacy ?? "private"}
                      onChange={(e) =>
                        updateOption(accountId, "privacy", e.target.value)
                      }
                    >
                      <option value="private">Privée</option>
                      <option value="unlisted">Non répertoriée</option>
                      <option value="public">Publique</option>
                    </select>
                    <Input
                      aria-label="Tags YouTube"
                      placeholder="Tags, séparés par des virgules"
                      onChange={(e) =>
                        updateOption(
                          accountId,
                          "tags",
                          e.target.value
                            .split(",")
                            .map((v) => v.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={options[accountId]?.madeForKids ?? false}
                        onChange={(e) =>
                          updateOption(
                            accountId,
                            "madeForKids",
                            e.target.checked,
                          )
                        }
                      />{" "}
                      Contenu destiné aux enfants
                    </label>
                    <FieldLabel htmlFor={`thumbnail-${accountId}`}>
                      Miniature YouTube (image, 2 Mo maximum)
                    </FieldLabel>
                    <Input
                      id={`thumbnail-${accountId}`}
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 2 * 1024 * 1024) {
                          setError("Miniature de 2 Mo maximum.");
                          return;
                        }
                        setUploading(true);
                        try {
                          const form = new FormData();
                          form.set("file", file);
                          const response = await fetch("/api/media", {
                            method: "POST",
                            body: form,
                          });
                          const body = await response.json();
                          if (!response.ok) throw new Error(body.error);
                          updateOption(
                            accountId,
                            "thumbnailId",
                            body.result.id,
                          );
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setUploading(false);
                        }
                      }}
                    />
                    {options[accountId]?.thumbnailId && (
                      <img
                        className="thumbnail-preview"
                        src={`/api/media/${options[accountId]?.thumbnailId}`}
                        alt="Miniature YouTube"
                      />
                    )}
                  </>
                )}
                {a.platform === "INSTAGRAM" && (
                  <select
                    className="native-select"
                    aria-label="Format Instagram"
                    value={options[accountId]?.kind ?? "FEED"}
                    onChange={(e) =>
                      updateOption(accountId, "kind", e.target.value)
                    }
                  >
                    <option value="FEED">Fil / Reel</option>
                    <option value="STORIES">Story</option>
                  </select>
                )}
                {a.platform === "BLUESKY" && (
                  <Input
                    aria-label="Description des images"
                    placeholder="Description des images (accessibilité)"
                    onChange={(e) =>
                      updateOption(accountId, "alt", e.target.value)
                    }
                  />
                )}{" "}
                {a.platform === "TIKTOK" && (
                  <p className="muted">
                    Envoi en brouillon. Vous finaliserez la publication dans
                    TikTok.
                  </p>
                )}
              </Field>
            );
          })}
          <Field>
            <FieldLabel htmlFor="publication-date">Programmation</FieldLabel>
            <Input
              id="publication-date"
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            <Input
              aria-label="Fuseau de publication"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
            />
          </Field>
        </FieldGroup>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="button-row">
          <Button
            variant="outline"
            disabled={busy || uploading}
            onClick={() => void save()}
          >
            Enregistrer le brouillon
          </Button>
          <Button
            disabled={busy || uploading || !selected.length || !when}
            onClick={() => void save(true, true)}
          >
            Programmer
          </Button>
          <Button
            disabled={busy || uploading || !selected.length}
            onClick={() => void save(true)}
          >
            Publier maintenant
          </Button>
        </div>
      </section>
      <aside className="panel post-preview-panel">
        <h2>Aperçu</h2>
        <p className="section-description">
          {selected.length} compte(s) · {media.length} média(s)
        </p>
        {selected.length ? (
          selected.map((id) => {
            const a = accounts.find((a) => a.id === id)!;
            return (
              <article className="social-preview" key={id}>
                <strong>
                  {a.username} · {a.platform}
                </strong>
                <p>
                  {options[id]?.text || text || "Votre texte apparaîtra ici."}
                </p>
                <div className="preview-media">
                  {media.map((m) =>
                    m.mime.startsWith("image/") ? (
                      <img
                        key={m.id}
                        src={`/api/media/${m.id}`}
                        alt={options[id]?.alt ?? "Média de la publication"}
                      />
                    ) : (
                      <video
                        key={m.id}
                        src={`/api/media/${m.id}`}
                        controls
                        preload="metadata"
                      />
                    ),
                  )}
                </div>
                {a.platform === "TIKTOK" && <small>Brouillon TikTok</small>}
              </article>
            );
          })
        ) : (
          <p className="post-preview">
            {text || "Votre texte apparaîtra ici."}
          </p>
        )}
      </aside>
    </div>
  );
}
