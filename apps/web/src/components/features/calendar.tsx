"use client";
import Link from "next/link";
import { useState } from "react";
import {
  zonedDateTimeToUtc,
  calendarAnchor,
  shiftCalendarMonth,
} from "@socialplug/shared/dates";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOps, ActionButton } from "./operations";
type Data = Record<string, any>;
export const statusNames: Record<string, string> = {
  DRAFT: "Brouillon",
  SCHEDULED: "Programmée",
  PUBLISHING: "En cours",
  PUBLISHED: "Publiée",
  UPLOADED: "Brouillon TikTok livré",
  PARTIAL: "Partiellement publiée",
  FAILED: "Échec",
  MISSED: "En retard",
};
export function Calendar({
  posts,
  accounts,
  timezone,
}: {
  posts: Data[];
  accounts: Data[];
  timezone: string;
}) {
  const { run } = useOps();
  const [view, setView] = useState("month");
  const [anchor, setAnchor] = useState(() =>
    calendarAnchor(new Date(), timezone),
  );
  const [account, setAccount] = useState("");
  const [status, setStatus] = useState("");
  const postDayKey = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  const dayKey = (date: Date) => date.toISOString().slice(0, 10);
  const filtered = posts.filter(
    (p) =>
      (!account || p.targets.some((t: Data) => t.accountId === account)) &&
      (!status || p.status === status),
  );
  const first = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1, 12),
  );
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (view === "week") {
    start.setTime(anchor.getTime());
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  }
  const days = Array.from(
    { length: view === "week" ? 7 : 42 },
    (_, i) => new Date(start.getTime() + i * 86400_000),
  );
  const card = (p: Data) => (
    <article
      key={p.id}
      className="calendar-post"
      draggable={["DRAFT", "SCHEDULED", "FAILED", "PARTIAL", "MISSED"].includes(
        p.status,
      )}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", p.id)}
      style={{ borderLeftColor: p.profile?.color ?? "#0866ff" }}
    >
      <Link href={`/composer?id=${p.id}`}>
        <p>{p.text || "Publication média"}</p>
        <small>
          {p.scheduledFor
            ? new Intl.DateTimeFormat("fr", {
                timeZone: timezone,
                dateStyle: "short",
                timeStyle: "short",
              }).format(new Date(p.scheduledFor))
            : "Sans date"}
        </small>
      </Link>
      <Badge variant="secondary">{statusNames[p.status] ?? p.status}</Badge>
    </article>
  );
  return (
    <section className="panel">
      <div className="feature-toolbar">
        <Tabs value={view} onValueChange={setView}>
          <TabsList>
            <TabsTrigger value="month">Mois</TabsTrigger>
            <TabsTrigger value="week">Semaine</TabsTrigger>
            <TabsTrigger value="agenda">Agenda</TabsTrigger>
          </TabsList>
        </Tabs>
        <select
          className="native-select"
          aria-label="Filtrer par compte"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
        >
          <option value="">Tous les comptes</option>
          {accounts.map((a) => (
            <option value={a.id} key={a.id}>
              {a.username}
            </option>
          ))}
        </select>
        <select
          className="native-select"
          aria-label="Filtrer par statut"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Tous les statuts</option>
          {Object.entries(statusNames).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        <Button asChild>
          <Link href="/composer">Nouvelle publication</Link>
        </Button>
      </div>
      {view !== "agenda" && (
        <div className="calendar-navigation">
          <Button
            variant="outline"
            onClick={() => {
              const date = new Date(anchor);
              view === "month"
                ? date.setTime(shiftCalendarMonth(date, -1).getTime())
                : date.setUTCDate(date.getUTCDate() - 7);
              setAnchor(date);
            }}
          >
            Précédent
          </Button>
          <h2>
            {anchor.toLocaleDateString("fr", {
              timeZone: "UTC",
              month: "long",
              year: "numeric",
            })}
          </h2>
          <Button
            variant="outline"
            onClick={() => {
              const date = new Date(anchor);
              view === "month"
                ? date.setTime(shiftCalendarMonth(date, 1).getTime())
                : date.setUTCDate(date.getUTCDate() + 7);
              setAnchor(date);
            }}
          >
            Suivant
          </Button>
        </div>
      )}
      {view === "agenda" ? (
        <div className="agenda-list">
          {filtered.map((p) => (
            <div key={p.id}>
              {card(p)}
              <div className="button-row">
                {["DRAFT", "FAILED", "PARTIAL", "SCHEDULED"].includes(
                  p.status,
                ) && (
                  <ActionButton
                    operation="publish_post"
                    input={{ id: p.id }}
                    label="Publier / retenter"
                  />
                )}
                <ActionButton
                  operation="delete_post"
                  input={{ id: p.id }}
                  label="Supprimer"
                />
              </div>
              {p.targets.map((t: Data) => (
                <p className="muted" key={t.id}>
                  {t.account.username} : {statusNames[t.status] ?? t.status}{" "}
                  {t.error && `· ${t.error}`}{" "}
                  {t.liveUrl && (
                    <a href={t.liveUrl} target="_blank" rel="noreferrer">
                      Voir la publication
                    </a>
                  )}
                </p>
              ))}
            </div>
          ))}
          {!filtered.length && (
            <p className="empty-copy">Aucune publication pour ces filtres.</p>
          )}
        </div>
      ) : (
        <div className="calendar-scroll">
          <div className="calendar-grid">
            {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => (
              <strong className="weekday" key={d}>
                {d}
              </strong>
            ))}
            {days.map((day) => (
              <div
                className="calendar-cell"
                key={dayKey(day)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain");
                  const p = posts.find((p) => p.id === id);
                  if (p)
                    void run("publish_post", {
                      id,
                      scheduledFor: zonedDateTimeToUtc(
                        `${dayKey(day)}T09:00`,
                        timezone,
                      ),
                    });
                }}
              >
                <time>{day.getUTCDate()}</time>
                {filtered
                  .filter(
                    (p) =>
                      p.scheduledFor &&
                      postDayKey(new Date(p.scheduledFor)) === dayKey(day),
                  )
                  .map(card)}
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="section-description">
        Fuseau : {timezone}. Glissez une publication vers un jour pour proposer
        une reprogrammation à 09:00, puis confirmez l’aperçu.
      </p>
    </section>
  );
}
