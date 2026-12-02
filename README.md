# SocialPlug

Gestionnaire personnel de réseaux sociaux, auto-hébergé sur un PC Windows. Une seule personne, une seule installation : pas de SaaS, pas d'équipe, pas de facturation.

- **Réseaux** : Facebook, Instagram, Threads, LinkedIn, YouTube, TikTok (brouillon), Telegram, Bluesky, WhatsApp Cloud API.
- **Publication** : compositeur, variantes par réseau, médias, carrousels, Reels avec couverture, calendrier mois/semaine/agenda, programmation confirmée et reprise après interruption.
- **Messagerie** : inbox unifiée, commentaires, contacts, fenêtres de 24 h WhatsApp, modèles.
- **Automatisations** : mot-clé vers message privé, accueil, séquences, audiences et diffusions cadencées.
- **Statistiques et publicités** : collecte périodique, comparaisons, meilleurs horaires, Meta Ads (créations en pause).
- **MCP** : 86 outils et trois prompts pour piloter SocialPlug depuis un client MCP (Claude Code, Claude Desktop). Toute action publique passe par un aperçu et une confirmation.
- **PWA** installable, thème clair/sombre, interface en français.

## Sécurité

- Écoute uniquement sur `127.0.0.1` ; HTTPS local optionnel via un proxy Node.
- Jetons sociaux et identifiants d'applications chiffrés en AES-256-GCM avec contexte par compte.
- Connexion par mot de passe (bcrypt), verrouillage après cinq échecs, sessions en base, contrôle d'origine des mutations.
- Confirmations liées à un instantané immuable, valables dix minutes et à usage unique.
- Connexion aux réseaux uniquement par OAuth officiel (ou jeton / mot de passe d'application lorsque le réseau le prévoit).

## Architecture

Monorepo pnpm en TypeScript :

| Dossier | Rôle |
|---|---|
| `apps/web` | Dashboard Next.js 15 |
| `apps/worker` | Worker pg-boss : publications, collectes, automatisations |
| `apps/relay` | Relais Cloudflare signé pour les webhooks (optionnel) |
| `packages/core` | Services métier partagés par le dashboard et le MCP |
| `packages/db` | Schéma Prisma 7 / PostgreSQL |
| `packages/mcp` | Serveur MCP HTTP et pont stdio |
| `packages/shared` | Utilitaires communs |

Détails : [architecture](Docs/architecture-socialplug-perso.md), [connexions aux plateformes](Docs/CONNEXIONS.md), [identifiants dans l'interface](Docs/IDENTIFIANTS-INTERFACE.md), [PWA](Docs/PWA.md).

## Installation (Windows)

Prérequis : Node 22.12 ou plus, pnpm 12.3.4, PostgreSQL 16.

```powershell
pnpm install --frozen-lockfile
pnpm setup:local
pnpm db:local init
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm password
pnpm build
powershell -File scripts/start-local.ps1
```

Dashboard : http://127.0.0.1:3000. Les identifiants des applications (Meta, Google, LinkedIn, Threads, TikTok, stockage Supabase, relais) se saisissent ensuite dans **Réglages → Identifiants des applications**, puis chaque réseau se connecte depuis **Comptes sociaux**.

Le PC et les services doivent rester allumés aux heures programmées : SocialPlug ne publie pas pendant la veille.

## Validation

```powershell
pnpm typecheck
pnpm test:prepare
pnpm test
pnpm build
pnpm test:e2e
pnpm mcp:check
```

Les tests utilisent une base PostgreSQL dédiée et des transports HTTP simulés : aucun appel réel aux réseaux sociaux.

## Licence

[MIT](LICENSE). Composants shadcn/ui : voir [LICENSES](LICENSES/).
