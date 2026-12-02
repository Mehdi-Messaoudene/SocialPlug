"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { ActionButton } from "./operations";
type Data = Record<string, any>;
export function Analytics({
  data,
  accounts,
}: {
  data: Data;
  accounts: Data[];
}) {
  const router = useRouter();
  const search = useSearchParams();
  const update = (key: string, value: string) => {
    const p = new URLSearchParams(search);
    p.set(key, value);
    router.push(`/analytics?${p}`);
  };
  const metrics: Record<string, string> = {
    views: "Vues",
    reach: "Portée",
    likes: "J’aime",
    comments: "Commentaires",
    shares: "Partages",
    saves: "Enregistrements",
    clicks: "Clics",
  };
  return (
    <>
      <div className="feature-toolbar">
        <select
          aria-label="Période statistique"
          className="native-select"
          value={search.get("days") ?? "30"}
          onChange={(e) => update("days", e.target.value)}
        >
          <option value="7">7 jours</option>
          <option value="30">30 jours</option>
          <option value="90">90 jours</option>
        </select>
        <select
          aria-label="Compte statistique"
          className="native-select"
          value={search.get("accountId") ?? ""}
          onChange={(e) => update("accountId", e.target.value)}
        >
          <option value="">Tous les comptes</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.username}
            </option>
          ))}
        </select>
        {accounts
          .filter(
            (a) => !["TELEGRAM", "WHATSAPP", "LINKEDIN"].includes(a.platform),
          )
          .map((a) => (
            <ActionButton
              key={a.id}
              operation="sync_analytics"
              input={{ accountId: a.id, task: "discover" }}
              label={`Découvrir · ${a.username}`}
            />
          ))}
      </div>
      <p className="section-description">{data.definition}</p>
      <p className="section-description">
        Dernière synchronisation :{" "}
        {data.sync?.some((s: Data) => s.lastSyncAt)
          ? new Date(
              Math.max(
                ...data.sync
                  .filter((s: Data) => s.lastSyncAt)
                  .map((s: Data) => new Date(s.lastSyncAt).getTime()),
              ),
            ).toLocaleString("fr")
          : "aucune mesure synchronisée"}
        . Les fréquences et prochains passages sont visibles dans les réglages.
      </p>
      <div className="analytics-kpis">
        {Object.entries(metrics).map(([key, label]) => (
          <section key={key} className="metric">
            <div>
              <h2>{label}</h2>
              <strong>
                {data.current[key] === null
                  ? "—"
                  : Number(data.current[key]).toLocaleString("fr")}
              </strong>
              <p className="muted">
                Période précédente :{" "}
                {data.previous[key] === null
                  ? "—"
                  : Number(data.previous[key]).toLocaleString("fr")}
              </p>
            </div>
          </section>
        ))}
      </div>
      <div className="feature-columns">
        <section className="panel">
          <h2>Publications les plus engageantes</h2>
          {data.top.map((p: Data) => (
            <article className="stat-post" key={p.id}>
              <strong>{p.account.username}</strong>
              <p>{p.caption || "Publication média"}</p>
              <small>
                {p.metrics[0]?.likes ?? "—"} J’aime ·{" "}
                {p.metrics[0]?.comments ?? "—"} commentaires ·{" "}
                {p.metrics[0]?.shares ?? "—"} partages
              </small>
              {p.permalink && (
                <a href={p.permalink} target="_blank" rel="noreferrer">
                  Voir
                </a>
              )}
            </article>
          ))}
          {!data.top.length && (
            <p className="empty-copy">
              Les statistiques apparaîtront après connexion et synchronisation
              d’un compte.
            </p>
          )}
        </section>
        <section className="panel">
          <h2>Meilleures heures observées</h2>
          <p className="section-description">
            Engagement moyen par publication · votre fuseau horaire.
          </p>
          <div className="heatmap">
            {Array.from({ length: 7 }, (_, day) => (
              <div key={day}>
                <strong>
                  {["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"][day]}
                </strong>
                {Array.from({ length: 24 }, (_, hour) => {
                  const cell = data.bestTimes.find(
                    (c: Data) => c.day === day && c.hour === hour,
                  );
                  const max = Math.max(
                    1,
                    ...data.bestTimes.map((c: Data) => c.engagement / c.posts),
                  );
                  return (
                    <span
                      key={hour}
                      title={`${hour} h · ${cell ? `${(cell.engagement / cell.posts).toFixed(1)} interactions/post (${cell.posts} posts)` : "aucune mesure"}`}
                      style={{
                        background: cell
                          ? `rgba(8,102,255,${0.15 + (0.85 * (cell.engagement / cell.posts)) / max})`
                          : "var(--muted)",
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <h2 className="section-spaced">Abonnés</h2>
          {data.followers.slice(-20).map((s: Data) => (
            <p className="follower-row" key={s.id}>
              {accounts.find((a) => a.id === s.accountId)?.username}{" "}
              <time>{new Date(s.takenAt).toLocaleDateString("fr")}</time>
              <strong>{s.followers}</strong>
            </p>
          ))}
          {!data.followers.length && (
            <p className="empty-copy">Aucune mesure d’abonnés disponible.</p>
          )}
        </section>
      </div>
      <section className="panel section-spaced">
        <h2>Historique des relevés</h2>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Compte</th>
                <th>Vues</th>
                <th>J’aime</th>
                <th>Commentaires</th>
              </tr>
            </thead>
            <tbody>
              {data.timeseries.slice(-100).map((m: Data) => (
                <tr key={m.id}>
                  <td>{new Date(m.takenAt).toLocaleString("fr")}</td>
                  <td>
                    {accounts.find((a) => a.id === m.post.accountId)?.username}
                  </td>
                  <td>{m.views ?? "—"}</td>
                  <td>{m.likes ?? "—"}</td>
                  <td>{m.comments ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
