import { requireSession } from "@/lib/session";
import {
  getSettings,
  getHealth,
  runTool,
  publicView,
  getIntegrationStatuses,
} from "@socialplug/core";
import { IntegrationSettings } from "@/components/features/integrations";
import { AppShell } from "@/components/app-shell";
import { SettingsForm } from "@/components/settings-form";
import { OperationsProvider } from "@/components/features/operations";
import { AccountManager, Profiles } from "@/components/features/accounts";
import { PasswordForm } from "@/components/features/password";
import { ThemeControl } from "@/components/features/theme";
import { PwaInstall } from "@/components/features/pwa-install";
import { cookies } from "next/headers";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { oauthFailureMessage } from "@/lib/oauth-result";
export const dynamic = "force-dynamic";
export default async function SettingsPage({ searchParams }: {
  searchParams: Promise<{ connection?: string; reason?: string }>;
}) {
  await requireSession();
  const result = await searchParams;
  const [settings, health, accounts, profiles, polling, integrations] =
    await Promise.all([
      getSettings(),
      getHealth(),
      runTool("list_accounts"),
      runTool("list_profiles"),
      runTool("get_polling_config"),
      getIntegrationStatuses(),
    ]);
  return (
    <AppShell active="settings" {...settings}>
      <div className="page-heading left">
        <h1>Réglages</h1>
        <p>Votre espace personnel et l’état de vos connexions.</p>
      </div>
      {result.connection === "success" && accounts.length > 0 && (
        <Alert role="status">
          <AlertTitle>Connexion terminée</AlertTitle>
          <AlertDescription>Le compte autorisé est disponible dans Comptes sociaux.</AlertDescription>
        </Alert>
      )}
      {(result.connection === "failed" || (result.connection === "success" && accounts.length === 0)) && (
        <Alert variant="destructive">
          <AlertTitle>Connexion non terminée</AlertTitle>
          <AlertDescription>{oauthFailureMessage(result.reason)}</AlertDescription>
        </Alert>
      )}
      <div className="settings-columns">
        <section className="panel">
          <h2>Votre espace</h2>
          <p className="section-description">
            Un profil par défaut pour regrouper vos comptes.
          </p>
          <SettingsForm {...settings} />
        </section>
        <section className="panel">
          <h2>État du système</h2>
          <dl className="system-list">
            <div>
              <dt>Base de données</dt>
              <dd>
                <span className="status-dot online" />
                Connectée
              </dd>
            </div>
            <div>
              <dt>Worker</dt>
              <dd>
                <span
                  className={
                    health.workerOnline ? "status-dot online" : "status-dot"
                  }
                />
                {health.workerOnline ? "En ligne" : "Arrêté"}
              </dd>
            </div>
            <div>
              <dt>Langue</dt>
              <dd>Français</dd>
            </div>
            <div>
              <dt>Accès dashboard</dt>
              <dd>Local uniquement</dd>
            </div>
            <div>
              <dt>Session</dt>
              <dd>30 jours</dd>
            </div>
            <div>
              <dt>Chiffrement des jetons</dt>
              <dd>AES-256-GCM</dd>
            </div>
          </dl>
          <p className="section-description">
            Le MCP local est disponible. Le relais nécessite un hébergement
            Cloudflare configuré.
          </p>
        </section>
      </div>
      <IntegrationSettings initial={integrations} />
      <OperationsProvider>
        <AccountManager {...publicView({ accounts, profiles, polling })} />
        <Profiles profiles={publicView(profiles)} />
      </OperationsProvider>
      <PasswordForm />
      <ThemeControl
        initialTheme={(await cookies()).get("socialplug_theme")?.value}
      />
      <PwaInstall />
      <section className="panel section-spaced">
        <h2>Clients IA et relais</h2>
        <p className="section-description">
          MCP : {process.env.APP_ORIGIN ?? "http://127.0.0.1:3000"}/api/mcp · accès protégé par le jeton local
          généré à l’installation.
        </p>
        <p className="section-spaced">
          Le pont stdio compilé se trouve dans packages/mcp/dist/bridge.js.
          Consultez Docs/CONNEXIONS.md pour les configurations Claude Code et
          Claude Desktop.
        </p>
        <p>
          Dernier événement du relais :{" "}
          {health.relay
            ? health.relay.receivedAt.toLocaleString("fr", {
                timeZone: settings.timezone,
              })
            : "Aucun événement reçu"}
          .
        </p>
      </section>
    </AppShell>
  );
}
