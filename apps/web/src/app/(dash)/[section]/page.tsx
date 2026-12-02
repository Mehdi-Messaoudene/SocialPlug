import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { OperationsProvider } from "@/components/features/operations";
import { Composer } from "@/components/features/composer";
import { Calendar } from "@/components/features/calendar";
import { Inbox } from "@/components/features/inbox";
import { Comments } from "@/components/features/comments";
import { Analytics } from "@/components/features/analytics";
import { Automations } from "@/components/features/automations";
import { Ads } from "@/components/features/ads";
import { getSettings, runTool, publicView } from "@socialplug/core";
import { getDb } from "@socialplug/db";
export const dynamic = "force-dynamic";
const titles: Record<string, [string, string]> = {
  composer: [
    "Composer",
    "Préparez une publication, puis vérifiez les destinations avant de confirmer.",
  ],
  calendar: [
    "Calendrier",
    "Brouillons, programmation et suivi des publications.",
  ],
  inbox: [
    "Inbox",
    "Les conversations de vos comptes, réunies au même endroit.",
  ],
  comments: [
    "Commentaires",
    "Répondez et traitez vos commentaires et mentions.",
  ],
  analytics: [
    "Statistiques",
    "Mesures disponibles, historique et engagement de vos publications.",
  ],
  automations: [
    "Automatisations",
    "Préparez vos règles en pause, puis confirmez leur activation.",
  ],
  ads: [
    "Publicités Meta",
    "Campagnes, ensembles et publicités créés en pause.",
  ],
  notifications: [
    "Notifications",
    "Retards, synchronisations et événements du système.",
  ],
};
export default async function FeaturePage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireSession();
  const { section } = await params;
  const query = await searchParams;
  const title = titles[section];
  if (!title) notFound();
  const [settings, accounts] = await Promise.all([
    getSettings(),
    runTool("list_accounts"),
  ]);
  const db = getDb();
  let content: React.ReactNode;
  if (section === "composer") {
    const [profiles, initial] = await Promise.all([
      runTool("list_profiles"),
      query.id ? runTool("get_post", { id: query.id }) : null,
    ]);
    content = (
      <Composer
        accounts={publicView(accounts)}
        profiles={publicView(profiles)}
        timezone={settings.timezone}
        initial={initial ? publicView(initial) : undefined}
      />
    );
  } else if (section === "calendar")
    content = (
      <Calendar
        posts={publicView(await runTool("list_posts", { limit: 500 }))}
        accounts={publicView(accounts)}
        timezone={settings.timezone}
      />
    );
  else if (section === "inbox")
    content = (
      <Inbox
        conversations={publicView(await runTool("list_conversations"))}
        accounts={publicView(accounts)}
      />
    );
  else if (section === "comments")
    content = (
      <Comments
        engagement={publicView(await runTool("list_engagement"))}
        accounts={publicView(accounts)}
      />
    );
  else if (section === "analytics")
    content = (
      <Analytics
        data={publicView(
          await runTool("get_analytics_summary", {
            days: Number(query.days) || 30,
            accountId: query.accountId || undefined,
          }),
        )}
        accounts={publicView(accounts)}
      />
    );
  else if (section === "automations") {
    const [rules, welcome, broadcasts, sequences, runs, contacts] =
      await Promise.all([
        runTool("list_comment_automations"),
        runTool("list_welcome_rules"),
        runTool("list_broadcasts"),
        runTool("list_sequences"),
        runTool("get_comment_automation_runs"),
        db.contact.findMany({ take: 500 }),
      ]);
    content = (
      <Automations
        {...publicView({
          accounts,
          rules,
          welcome,
          broadcasts,
          sequences,
          runs,
          contacts,
        })}
      />
    );
  } else if (section === "ads")
    content = (
      <Ads
        accounts={publicView(accounts)}
        cached={publicView(
          await db.adEntity.findMany({
            orderBy: { updatedAt: "desc" },
            take: 100,
          }),
        )}
      />
    );
  else
    content = (
      <section className="panel">
        <h2>Événements récents</h2>
        {(
          await db.notification.findMany({
            orderBy: { createdAt: "desc" },
            take: 100,
          })
        ).map((n) => (
          <article className="automation-row" key={n.id}>
            <p>{n.message}</p>
            <small>
              {n.createdAt.toLocaleString("fr", {
                timeZone: settings.timezone,
              })}
            </small>
          </article>
        ))}
      </section>
    );
  return (
    <AppShell active={section} {...settings}>
      <div className="page-heading left">
        <h1>{title[0]}</h1>
        <p>{title[1]}</p>
      </div>
      <OperationsProvider>{content}</OperationsProvider>
    </AppShell>
  );
}
