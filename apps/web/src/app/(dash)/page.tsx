import Link from "next/link";
import {
  UsersRound,
  FileText,
  TriangleAlert,
  Check,
  ChevronRight,
  CalendarDays,
  Database,
  CircleHelp,
} from "lucide-react";
import { requireSession } from "@/lib/session";
import { getSettings, getHealth } from "@socialplug/core";
import { AppShell } from "@/components/app-shell";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
export const dynamic = "force-dynamic";
export default async function HomePage() {
  await requireSession();
  const [settings, health] = await Promise.all([getSettings(), getHealth()]);
  const stats = [
    { label: "Comptes connectés", value: health.accounts, icon: UsersRound },
    {
      label: "Publications programmées",
      value: health.scheduled,
      icon: FileText,
    },
    {
      label: "Jobs en échec",
      value: health.failedJobs ?? "—",
      icon: health.failedJobs === null ? CircleHelp : TriangleAlert,
    },
  ];
  return (
    <AppShell active="home" {...settings}>
      <div className="page-heading">
        <h1>Votre espace social, au même endroit.</h1>
        <p>Connectez vos comptes pour préparer vos premières publications.</p>
      </div>
      <div className="metrics">
        {stats.map(({ label, value, icon: Icon }, index) => (
          <section className="metric" key={label}>
            <span
              className={
                index === 2 && Number(value) > 0
                  ? "metric-icon warning"
                  : "metric-icon"
              }
            >
              <Icon />
            </span>
            <div>
              <h2>{label}</h2>
              <strong>{value}</strong>
            </div>
          </section>
        ))}
      </div>
      <div className="dashboard-columns">
        <section className="panel">
          <h2>Préparer votre espace</h2>
          <p className="section-description">
            Suivez ces étapes pour bien démarrer avec SocialPlug.
          </p>
          <div className="checklist">
            <div className="checklist-row">
              <span className="step completed">
                <Check />
              </span>
              <div>
                <h3>Sécuriser le dashboard</h3>
                <p>Votre accès personnel est protégé.</p>
              </div>
              <Check className="end-check" />
            </div>
            <Link href="/settings" className="checklist-row">
              <span className="step completed">
                <Database />
              </span>
              <div>
                <h3>Configurer la base de données</h3>
                <p>PostgreSQL est connecté et prêt.</p>
              </div>
              <ChevronRight />
            </Link>
            <Link href="/settings#accounts" className="checklist-row">
              <span className={health.accounts ? "step completed" : "step"}>
                {health.accounts ? <Check /> : 3}
              </span>
              <div>
                <h3>Connecter un premier compte</h3>
                <p>
                  {health.accounts
                    ? `${health.accounts} compte(s) connecté(s).`
                    : "Ajoutez Telegram, Bluesky ou autorisez vos comptes sociaux."}
                </p>
              </div>
              <ChevronRight />
            </Link>
          </div>
        </section>
        <section className="panel">
          <h2>Prochaines publications</h2>
          {health.nextPosts.length ? (
            health.nextPosts.map((p) => (
              <Link
                className="upcoming-row"
                href={`/composer?id=${p.id}`}
                key={p.id}
              >
                <p>{p.text.slice(0, 140) || "Publication média"}</p>
                <small>
                  {p.scheduledFor?.toLocaleString("fr", {
                    timeZone: settings.timezone,
                  })}
                </small>
              </Link>
            ))
          ) : (
            <Empty className="publication-empty">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarDays />
                </EmptyMedia>
                <EmptyTitle>Aucune publication programmée</EmptyTitle>
                <EmptyDescription>
                  <Link href="/composer">
                    Préparer votre première publication
                  </Link>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </section>
      </div>
      <Alert className="worker-alert">
        <span
          className={health.workerOnline ? "status-dot online" : "status-dot"}
        />
        <AlertTitle>
          {health.workerOnline ? "Worker en ligne" : "Worker arrêté"}
        </AlertTitle>
        <AlertDescription>
          {health.workerOnline
            ? "Les publications confirmées, les synchronisations et les règles actives sont prises en charge."
            : "Démarrez le worker pour traiter les publications et les synchronisations."}
        </AlertDescription>
      </Alert>
      <section className="panel section-spaced">
        <h2>À traiter</h2>
        <div className="button-row">
          <Link href="/inbox">{health.unread} message(s) non lu(s)</Link>
          <Link href="/comments">
            {health.unhandled} commentaire(s) à traiter
          </Link>
        </div>
        {health.accountStates
          .filter(
            (a) =>
              a.status !== "CONNECTED" ||
              (a.tokenExpiresAt && a.tokenExpiresAt < new Date()),
          )
          .map((a) => (
            <p key={a.id} className="section-description">
              {a.username} · {a.platform} : reconnexion nécessaire.
            </p>
          ))}
      </section>
      {health.notifications.length > 0 && (
        <section className="panel notifications">
          <h2>Notifications</h2>
          {health.notifications.map((item) => (
            <p key={item.id}>{item.message}</p>
          ))}
        </section>
      )}
    </AppShell>
  );
}
