"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { useOps, ActionButton } from "./operations";
type Data = Record<string, any>;
const oauthNetworks = [
  ["FACEBOOK", "Facebook"],
  ["INSTAGRAM", "Instagram"],
  ["YOUTUBE", "YouTube"],
  ["LINKEDIN", "LinkedIn"],
  ["THREADS", "Threads"],
  ["TIKTOK", "TikTok"],
] as const;
export function AccountManager({
  accounts,
  profiles,
  polling,
}: {
  accounts: Data[];
  profiles: Data[];
  polling: Data[];
}) {
  const { run, busy } = useOps();
  const [platform, setPlatform] = useState("TELEGRAM");
  const [profileId, setProfile] = useState("default");
  const [fullMetaAccess, setFullMetaAccess] = useState(false);
  const [token, setToken] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [chatId, setChat] = useState("");
  const [businessId, setBusiness] = useState("");
  const [pollPlatform, setPollPlatform] = useState("TELEGRAM");
  async function connectOAuth(network: string, selectedProfile = profileId) {
    const result = await run("get_connect_url", {
      platform: network,
      profileId: selectedProfile,
      accessLevel:
        fullMetaAccess && ["FACEBOOK", "INSTAGRAM"].includes(network)
          ? "full"
          : "publish",
    });
    if (result?.url) window.location.assign(result.url);
  }
  async function connect() {
    const result = await run(
      platform === "TELEGRAM"
        ? "connect_telegram"
        : platform === "BLUESKY"
          ? "connect_bluesky"
          : "connect_whatsapp",
      {
        profileId,
        ...(platform === "TELEGRAM"
          ? { token, chatId }
          : platform === "BLUESKY"
            ? { identifier, password }
            : { token, phoneId: identifier, businessId }),
      },
    );
    if (result) {
      setToken("");
      setPassword("");
    }
  }
  return (
    <>
      <section className="panel accounts-panel" id="accounts">
        <h2>Comptes sociaux</h2>
        <div className="feature-columns section-spaced">
          <div>
            <FieldGroup>
              <Field>
                <FieldLabel>Profil</FieldLabel>
                <select
                  className="native-select"
                  aria-label="Profil du compte"
                  value={profileId}
                  onChange={(e) => setProfile(e.target.value)}
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                aria-label="Connexions OAuth"
              >
                {oauthNetworks.map(([network, name]) => (
                  <Button
                    key={network}
                    variant="outline"
                    disabled={busy}
                    onClick={() => void connectOAuth(network)}
                  >
                    {accounts.some(
                      (a) =>
                        a.platform === network &&
                        a.profileId === profileId &&
                        a.status === "CONNECTED",
                    )
                      ? "Reconnecter"
                      : "Connecter"}{" "}
                    {name}
                  </Button>
                ))}
              </div>
              <details>
                <summary>Options avancées</summary>
                <label className="section-description flex items-start gap-2 mt-3">
                  <input
                    type="checkbox"
                    checked={fullMetaAccess}
                    onChange={(e) => setFullMetaAccess(e.target.checked)}
                  />
                  Accès complet Meta (messages Facebook et publicités)
                </label>
              </details>
              <h3>Autres réseaux (jeton ou mot de passe d'application)</h3>
              <Field>
                <FieldLabel>Réseau</FieldLabel>
                <select
                  className="native-select"
                  aria-label="Réseau à connecter"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                >
                  {["TELEGRAM", "BLUESKY", "WHATSAPP"].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {["TELEGRAM", "WHATSAPP"].includes(platform) && (
                <Field>
                  <FieldLabel htmlFor="account-token">
                    Jeton{" "}
                    {platform === "TELEGRAM" ? "du bot" : "système WhatsApp"}
                  </FieldLabel>
                  <Input
                    id="account-token"
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                </Field>
              )}
              {platform === "TELEGRAM" && (
                <Field>
                  <FieldLabel htmlFor="chat-id">
                    Identifiant du canal/groupe ou @nom
                  </FieldLabel>
                  <Input
                    id="chat-id"
                    value={chatId}
                    onChange={(e) => setChat(e.target.value)}
                  />
                </Field>
              )}
              {["BLUESKY", "WHATSAPP"].includes(platform) && (
                <Field>
                  <FieldLabel htmlFor="account-identifier">
                    {platform === "BLUESKY"
                      ? "Identifiant Bluesky"
                      : "Identifiant du numéro WhatsApp"}
                  </FieldLabel>
                  <Input
                    id="account-identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                  />
                </Field>
              )}
              {platform === "BLUESKY" && (
                <Field>
                  <FieldLabel htmlFor="bsky-password">
                    Mot de passe d’application Bluesky
                  </FieldLabel>
                  <Input
                    id="bsky-password"
                    type="password"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              )}
              {platform === "WHATSAPP" && (
                <Field>
                  <FieldLabel htmlFor="business-id">
                    Identifiant du compte WhatsApp Business
                  </FieldLabel>
                  <Input
                    id="business-id"
                    value={businessId}
                    onChange={(e) => setBusiness(e.target.value)}
                  />
                </Field>
              )}
            </FieldGroup>
            <div className="button-row">
              <Button disabled={busy} onClick={() => void connect()}>
                Connecter le compte
              </Button>
            </div>
            <p className="section-description">
              Les jetons sont chiffrés avant stockage. Pour Meta et les autres
              connexions OAuth, renseignez d’abord les clés dans{" "}
              <a href="#integration-settings">Identifiants des applications</a>,
              puis autorisez votre compte sur le réseau.
            </p>
          </div>
          <div className="connected-accounts">
            {accounts.map((a) => (
              <article className="automation-row" key={a.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="break-words">{a.username}</strong>
                  <AccountStatus account={a} />
                </div>
                <p>
                  {a.platform} ·{" "}
                  {profiles.find((p) => p.id === a.profileId)?.name}
                </p>
                {a.tokenExpiresAt && (
                  <small>
                    Expiration :{" "}
                    {new Date(a.tokenExpiresAt).toLocaleDateString("fr")}
                  </small>
                )}
                <div className="button-row">
                  <ActionButton
                    operation="disconnect_account"
                    input={{ id: a.id }}
                    label="Déconnecter"
                  />
                  {!["TELEGRAM", "BLUESKY", "WHATSAPP"].includes(
                    a.platform,
                  ) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void connectOAuth(a.platform, a.profileId)}
                    >
                      Reconnecter
                    </Button>
                  )}
                </div>
              </article>
            ))}
            {!accounts.length && (
              <p className="empty-copy">
                Aucun compte connecté. Telegram et Bluesky peuvent être
                configurés sans application OAuth.
              </p>
            )}
          </div>
        </div>
      </section>
      <section className="panel section-spaced">
        <h2>Fréquences de synchronisation</h2>
        <p className="section-description">
          Activez seulement les tâches utiles. WhatsApp reçoit ses événements
          par le relais.
        </p>
        <select
          aria-label="Réseau du polling"
          className="native-select section-spaced"
          value={pollPlatform}
          onChange={(e) => setPollPlatform(e.target.value)}
        >
          {[
            "TELEGRAM",
            "BLUESKY",
            "FACEBOOK",
            "INSTAGRAM",
            "WHATSAPP",
            "YOUTUBE",
            "LINKEDIN",
            "THREADS",
            "TIKTOK",
          ].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <div className="polling-list">
          {polling
            .filter((p) => p.platform === pollPlatform)
            .map((p) => (
              <PollingRow key={p.id} config={p} />
            ))}
        </div>
      </section>
    </>
  );
}
function AccountStatus({ account }: { account: Data }) {
  const expiry = account.tokenExpiresAt
    ? new Date(account.tokenExpiresAt).getTime()
    : null;
  const now = Date.now();
  if (account.status === "DISCONNECTED")
    return <Badge variant="outline">Déconnecté</Badge>;
  if (account.status === "EXPIRED" || (expiry !== null && expiry <= now))
    return <Badge variant="destructive">Expiré</Badge>;
  if (expiry !== null && expiry <= now + 7 * 86_400_000)
    return <Badge variant="secondary">Expire bientôt</Badge>;
  return <Badge>Actif</Badge>;
}
function PollingRow({ config: p }: { config: Data }) {
  const { run, busy } = useOps();
  const [interval, setInterval] = useState(p.intervalMinutes);
  const [enabled, setEnabled] = useState(p.enabled);
  return (
    <div className="polling-row">
      <span>
        {
          (
            {
              discover: "Découverte",
              metrics_48h: "Statistiques < 48 h",
              metrics_30d: "Statistiques 2-30 jours",
              metrics_old: "Statistiques anciennes",
              followers: "Abonnés",
              comments: "Commentaires",
              dms: "Messages",
            } as Data
          )[p.task]
        }
      </span>
      <Input
        aria-label={`Intervalle ${p.platform} ${p.task}`}
        type="number"
        min={1}
        value={interval}
        onChange={(e) => setInterval(Number(e.target.value))}
      />
      <span>minutes</span>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />{" "}
        Actif
      </label>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || p.platform === "WHATSAPP"}
        onClick={() =>
          void run("update_polling_config", {
            platform: p.platform,
            task: p.task,
            intervalMinutes: interval,
            enabled,
          })
        }
      >
        Enregistrer
      </Button>
      <small>
        Dernière :{" "}
        {p.lastSyncAt ? new Date(p.lastSyncAt).toLocaleString("fr") : "-"} ·
        Prochaine :{" "}
        {p.nextSyncAt ? new Date(p.nextSyncAt).toLocaleString("fr") : "-"}
      </small>
    </div>
  );
}
export function Profiles({ profiles }: { profiles: Data[] }) {
  const { run, busy } = useOps();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#0866ff");
  const [editing, setEditing] = useState("");
  return (
    <section className="panel section-spaced">
      <h2>Profils et marques</h2>
      <FieldGroup className="feature-form">
        <Field>
          <FieldLabel htmlFor="profile-name">Nom du profil</FieldLabel>
          <Input
            id="profile-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="profile-color">Couleur</FieldLabel>
          <Input
            id="profile-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </Field>
      </FieldGroup>
      <Button
        disabled={busy || !name}
        onClick={() =>
          void run(editing ? "update_profile" : "create_profile", {
            id: editing || undefined,
            name,
            color,
          })
        }
      >
        {editing ? "Modifier" : "Créer le profil"}
      </Button>
      {profiles.map((p) => (
        <div className="profile-row" key={p.id}>
          <span style={{ background: p.color }} />
          <strong>{p.name}</strong>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(p.id);
              setName(p.name);
              setColor(p.color);
            }}
          >
            Modifier
          </Button>
          {!p.isDefault && (
            <ActionButton
              operation="delete_profile"
              input={{ id: p.id }}
              label="Supprimer"
            />
          )}
        </div>
      ))}
    </section>
  );
}
