# Architecture — SocialPlug (version perso, mono-utilisateur)

> Clone fonctionnel de PlugKit, **pour mon usage uniquement** : pas de SaaS, pas de facturation, pas d'équipe, pas de parrainage.
> Toutes les décisions ont été validées par Mohamed (sections 1 et 12). Les quelques points où tu n'as pas exprimé de préférence sont marqués **« défaut proposé »** : modifiables à tout moment.

---

## 1. Décisions validées

| Sujet | Choix ✅ |
|---|---|
| Réseaux | Instagram, Facebook (Pages), TikTok, YouTube, LinkedIn (profil perso), WhatsApp, Telegram, Threads, Bluesky — **pas de X** |
| IA clientes | **Claude Desktop / Claude Code** + **Cowork** (via le PC lié) |
| Hébergement | **PC Windows local**, process gérés par **pm2** |
| Exposition | **Aucune** : le PC n'est pas joignable depuis internet → **polling** |
| Webhooks entrants | **Relais Cloudflare Worker gratuit** pour **WhatsApp + Instagram + Facebook** ; le PC vient lire les événements ; polling en secours |
| OAuth | **localhost** quand le réseau l'accepte + **page relais HTTPS** pour TikTok et Threads |
| Médias publics | **Supabase Storage** |
| Base de données | **Postgres Supabase (cloud)** |
| File de jobs | **pg-boss** (dans Postgres) |
| Backend | **TypeScript / Node** |
| Dashboard | **Complet**, **Next.js + shadcn/ui**, protégé par **mot de passe** |
| MCP | **HTTP local** (`/api/mcp`) + **pont stdio** pour Claude Desktop |
| Fonctions | Publier/programmer · Messagerie + commentaires · Statistiques · Automatisations |
| Automatisations | Commentaire mot-clé → DM · Accueil nouveaux DM · Messages groupés + séquences · Publicités Meta |
| TikTok | **Envoi en brouillon** (tu valides dans l'appli TikTok) |
| Polling | **Configurable dans le dashboard** (rythme « Pro » par défaut) |

---

## 2. Vue d'ensemble

```mermaid
flowchart LR
  subgraph PC["💻 PC Windows (pm2)"]
    WEB["apps/web<br/>Next.js : dashboard + API + /api/mcp<br/>:3000 (127.0.0.1)"]
    WRK["apps/worker<br/>pg-boss : publication, polling,<br/>automatisations, séquences"]
    BRIDGE["pont stdio<br/>(mcp-remote)"]
    CORE["packages/core<br/>services + adaptateurs réseaux"]
    WEB --> CORE
    WRK --> CORE
  end

  subgraph CLAUDE["🤖 Clients IA"]
    CD["Claude Desktop"]
    CC["Claude Code"]
    CW["Cowork (via PC lié)"]
  end

  subgraph CLOUD["☁️ Cloud gratuit"]
    SB[("Supabase<br/>Postgres + Storage")]
    CF["Cloudflare Worker<br/>relais webhooks + page OAuth"]
  end

  subgraph NET["🌐 Réseaux sociaux"]
    META["Meta Graph<br/>(IG, FB, WhatsApp, Ads)"]
    OTH["TikTok · YouTube · LinkedIn<br/>Threads · Bluesky · Telegram"]
  end

  CD --> BRIDGE --> WEB
  CC -->|HTTP localhost| WEB
  CW -.->|bridge Cowork ↔ PC| CD
  CORE <--> SB
  CORE -->|API sortantes| META
  CORE -->|API sortantes| OTH
  META -->|webhooks| CF
  CF -->|insère les événements| SB
  META -->|télécharge médias| SB
```

**Principe clé :** le PC ne reçoit **jamais** de connexion entrante. Tout est sortant (PC → APIs, PC → Supabase). Ce qui doit être reçu depuis internet (webhooks, redirections OAuth HTTPS) passe par le Worker Cloudflare, qui dépose dans Supabase.

---

## 3. Arborescence du monorepo (pnpm)

```
socialplug/
├─ apps/
│  ├─ web/                 # Next.js 15 (App Router) + shadcn/ui
│  │  ├─ app/(auth)/login
│  │  ├─ app/(dash)/       # accueil, calendrier, composer, inbox, stats, automatisations, réglages
│  │  ├─ app/api/          # routes REST internes du dashboard
│  │  ├─ app/api/mcp/      # serveur MCP Streamable HTTP
│  │  └─ app/oauth/callback/[platform]  # callbacks localhost
│  ├─ worker/              # process Node : pg-boss + pollers + automatisations
│  └─ relay/               # Cloudflare Worker (wrangler) : webhooks + page OAuth HTTPS
├─ packages/
│  ├─ db/                  # Prisma schema + client + migrations
│  ├─ core/                # services métier (posts, inbox, stats, automations…)
│  │  └─ adapters/         # instagram, facebook, whatsapp, tiktok, youtube,
│  │                       # linkedin, threads, bluesky, telegram, meta-ads
│  ├─ mcp/                 # définition des outils MCP (appelle core)
│  └─ shared/              # types, zod schemas, crypto (AES-GCM), utils dates/fuseaux
├─ ecosystem.config.js     # pm2 : web + worker
├─ .env                    # secrets (jamais commité)
└─ docs/
```

`packages/mcp` et les routes du dashboard appellent **les mêmes services** de `packages/core` : une seule logique, deux interfaces (Claude et le dashboard).

---

## 4. Modèle de données (Prisma, Supabase Postgres)

| Table | Champs principaux | Rôle |
|---|---|---|
| `Profile` (défaut proposé) | id, name, color, isDefault | Regroupe les comptes par marque/projet |
| `Account` | id, profileId, platform, externalId, username, status (`CONNECTED`/`EXPIRED`/`DISCONNECTED`), **tokenEnc**, refreshTokenEnc, tokenExpiresAt, scopes, meta (json) | Un compte social connecté |
| `Media` | id, storagePath (nullable), publicUrl, **localPath**, mime, size, width, height, duration, archivedAt | Copie locale permanente sur le PC + copie Supabase temporaire |
| `Post` | id, profileId, text, mediaIds[], status (`DRAFT`/`SCHEDULED`/`PUBLISHING`/`PUBLISHED`/`PARTIAL`/`FAILED`/`MISSED`), scheduledFor, timezone | Un post « logique » |
| `PostTarget` | id, postId, accountId, platformOptions (json), status, externalPostId, liveUrl, error, attempts, publishedAt | Une déclinaison par compte |
| `ExternalPost` | id, accountId, externalId, permalink, type, publishedAt, caption, frozen | Posts découverts (y compris publiés hors outil) |
| `MetricSnapshot` | externalPostId, takenAt, views, reach, likes, comments, shares, saves, clicks | Séries temporelles des posts |
| `FollowerSnapshot` | accountId, takenAt, followers | Croissance d'abonnés |
| `Contact` | id, accountId, platformUserId, name, handle, phone, tags[] | Personne côté messagerie |
| `Conversation` | id, accountId, contactId, externalId, lastMessageAt, unread, windowExpiresAt | Fil de discussion |
| `Message` | id, conversationId, externalId (unique), direction (`IN`/`OUT`), text, attachments, deliveryStatus, sentAt | Message |
| `Engagement` | id, accountId, externalPostId, externalId (unique), kind (`COMMENT`/`REPLY`/`MENTION`), authorHandle, text, handled, hidden | Commentaires & mentions |
| `CommentAutomation` | id, accountId, postScope (post précis ou tous), keywords[], dmMessage, buttonUrl, publicReply, followUp, status | Mot-clé → DM |
| `AutomationRun` | automationId, engagementId, result, error, at | Journal |
| `WelcomeRule` | id, accountId, message, qualifyingQuestion, status | Accueil des nouveaux DM |
| `Broadcast` | id, accountId, audienceFilter (json), message/template, scheduledFor, status | Message groupé |
| `BroadcastRecipient` | broadcastId, contactId, status, error | Log par destinataire |
| `Sequence` / `SequenceStep` / `Enrollment` | trigger, steps (délai + message), currentStep, nextRunAt | Relances programmées |
| `AdEntity` | type (campaign/adset/ad), externalId, name, status, lastInsights (json) | Cache Meta Ads |
| `InboundEvent` | id, source (`meta`/`whatsapp`), payload (json), receivedAt, processedAt | Déposé par le relais Cloudflare |
| `PollingConfig` | platform, task (`discover`/`metrics_48h`/`metrics_30d`/`metrics_old`/`followers`/`comments`/`dms`), intervalMinutes, enabled | Réglable dans le dashboard |
| `Setting` | key, value | Fuseau horaire, mot de passe (hash), etc. |

**Sécurité des tokens :** la base étant **dans le cloud**, tous les tokens sont **chiffrés côté PC (AES-256-GCM)** avant d'être écrits. La clé `TOKEN_ENC_KEY` reste uniquement dans le `.env` du PC. Supabase ne voit jamais un token en clair.

---

## 5. Adaptateurs réseaux (`packages/core/adapters`)

Interface commune :

```ts
interface PlatformAdapter {
  platform: Platform;
  capabilities: { publish: boolean; draftOnly?: boolean; inbox: boolean;
                  comments: boolean; metrics: boolean; ads?: boolean };
  getAuthUrl(state: string): string;
  exchangeCode(code: string): Promise<TokenSet>;
  refresh?(account: Account): Promise<TokenSet>;
  publish(target: PostTarget, media: Media[]): Promise<PublishResult>;
  discoverPosts?(account): Promise<ExternalPost[]>;
  fetchMetrics?(account, posts): Promise<MetricSnapshot[]>;
  fetchFollowers?(account): Promise<number>;
  listComments?(account, since): Promise<Engagement[]>;
  replyComment?(account, commentId, text): Promise<void>;
  hideComment?/deleteComment?(...)
  listConversations?(account, since): Promise<...>;
  sendMessage?(account, recipient, payload): Promise<...>;
  sendPrivateReply?(account, commentId, text): Promise<...>; // IG/FB comment → DM
}
```

| Réseau | Connexion | Publication | Médias | Entrant | Particularités |
|---|---|---|---|---|---|
| **Instagram** | **Facebook Login** ✅ (localhost) → Page token | Graph API `media` + `media_publish` (feed, reels, carrousels, stories) | **URL publique Supabase** (Meta télécharge) | Webhooks via relais + polling commentaires/DM | Compte Pro relié à une Page. ~100 publications/24 h. Fenêtre de 24 h pour les DM |
| **Facebook Pages** | même Login | `/{page}/feed`, `/photos`, `/videos` | URL Supabase | Webhooks via relais + polling | Plusieurs Pages = plusieurs comptes |
| **WhatsApp** | Cloud API, numéro dédié, token système | — (messagerie) | URL Supabase | **Relais uniquement** (pas de polling possible) | Hors fenêtre de 24 h : **templates** approuvés obligatoires |
| **Meta Ads** | même Login (`ads_management`) | Campagnes, ensembles de pub, pubs, boost | — | Polling insights | Créé **en pause** par défaut, budgets en centimes |
| **TikTok** | OAuth → **page relais HTTPS** | **Brouillon** (`inbox/video/init`, FILE_UPLOAD) | Upload direct depuis le PC | Polling stats | Tu finalises la publication dans l'appli TikTok |
| **YouTube** | OAuth Google (localhost) | `videos.insert` en upload reprenable | Upload direct depuis le PC | Polling stats/commentaires | Quota de 10 000 unités/jour, soit environ 6 uploads par jour |
| **LinkedIn** | OAuth (localhost), « Share on LinkedIn » | `/rest/posts` (profil perso) | Upload direct (images/vidéos) | — (pas de stats perso via API) | Token de 60 jours, **sans refresh** : reconnexion tous les 2 mois |
| **Threads** | OAuth → **page relais HTTPS** | `threads` + `threads_publish` | URL Supabase | Polling réponses/stats | — |
| **Bluesky** | Identifiant + **mot de passe d'application** | `com.atproto.repo.createRecord` | Upload blob direct | Polling notifications | Le plus simple |
| **Telegram** | Token de bot @BotFather | `sendMessage`/`sendPhoto`/`sendVideo` vers canal/groupe | Upload direct | `getUpdates` (polling natif) | Le bot doit être admin du canal |

---

## 6. Flux principaux

### 6.1 Publication programmée

```mermaid
sequenceDiagram
  participant C as Claude / Dashboard
  participant W as apps/web
  participant DB as Supabase
  participant Q as pg-boss (worker)
  participant S as Supabase Storage
  participant R as Réseau
  C->>W: create_post(texte, médias, comptes, 18:00)
  W->>DB: Post + PostTargets (SCHEDULED)
  W->>Q: job "publish-target" startAfter=18:00 (×N)
  Note over Q: à 18:00 (si PC allumé)
  Q->>S: URL signée temporaire (IG/FB/Threads/WA)
  Q->>R: publish (ou upload direct YT/TikTok/LinkedIn/Bluesky/Telegram)
  R-->>Q: id + permalink / erreur
  Q->>DB: PostTarget PUBLISHED / FAILED (+ retry ×3 backoff)
  Q->>DB: Post = PUBLISHED / PARTIAL / FAILED
```

- `publish_post` en retry ne republie **jamais** une cible déjà `PUBLISHED`.
- **PC éteint à l'heure prévue** ✅ → le post est **toujours publié au réveil**, quel que soit le retard, et le retard est signalé (notification Windows + dashboard).
- **Après publication réussie de toutes les cibles** ✅ → le média est **copié sur le PC** (`MEDIA_ARCHIVE_DIR`), puis **supprimé de Supabase Storage**.

### 6.2 Commentaire mot-clé → DM (Instagram/Facebook)

```mermaid
sequenceDiagram
  participant M as Meta
  participant CF as Worker Cloudflare
  participant DB as Supabase
  participant WK as worker (PC)
  M->>CF: webhook "comments" (signé X-Hub-Signature-256)
  CF->>CF: vérifie la signature avec l'App Secret
  CF->>DB: INSERT InboundEvent
  WK->>DB: lit les InboundEvent non traités (toutes les 15-30 s)
  WK->>WK: normalise → Engagement (dédup externalId)
  WK->>WK: match mot-clé ? → CommentAutomation
  WK->>M: private reply (DM lié au commentaire) + réponse publique optionnelle
  WK->>DB: AutomationRun + Enrollment séquence de relance
```

En secours, le poller commentaires (intervalle configurable) récupère ce que le relais aurait manqué ; la déduplication se fait sur `externalId`. Meta autorise la réponse privée jusqu'à **7 jours** après le commentaire.

### 6.3 Statistiques (collecteur)

Jobs pg-boss récurrents pilotés par `PollingConfig` (valeurs par défaut = rythme Pro de PlugKit) :

| Tâche | Défaut |
|---|---|
| Découverte de nouveaux posts | 90 min |
| Posts < 48 h | 30 min |
| Posts < 30 j | 60 min |
| Posts > 30 j | hebdo |
| Posts > 180 j / supprimés | figés |
| Abonnés | quotidien |
| Commentaires (hors relais) | 5 min |
| DM (hors relais) | 5 min |

Chaque lecture renvoie `lastSyncAt` / `nextSyncAt`. Historique illimité (c'est ta base).

### 6.4 Messages groupés & séquences

- `Broadcast` : audience = filtre sur `Contact`/`Conversation` (tag, réseau, dernier message < X jours) → **aperçu du nombre de destinataires** → envoi en file avec cadence.
- **Contraintes Meta respectées par le code :** Instagram/Messenger = uniquement les contacts dont la **fenêtre de 24 h** est ouverte (`Conversation.windowExpiresAt`). WhatsApp hors fenêtre = **template** obligatoire. Les destinataires hors fenêtre sont exclus et comptés à part.
- `Sequence` : déclencheur (commentaire mot-clé, nouveau DM, inscription manuelle) → étapes (délai + message) → jobs pg-boss `startAfter`. Arrêt automatique si le contact répond.

---

## 7. Serveur MCP

- **Endpoint :** `http://127.0.0.1:3000/api/mcp` — Streamable HTTP stateless, `@modelcontextprotocol/sdk`.
- **Auth :** jeton Bearer statique `MCP_TOKEN` (dans `.env`), unique (défaut proposé). Pas besoin d'OAuth puisque tout est local.
- **Branchements :**
  - Claude Code : `claude mcp add --transport http socialplug http://127.0.0.1:3000/api/mcp --header "Authorization: Bearer <MCP_TOKEN>"`
  - Claude Desktop (`claude_desktop_config.json`) : pont stdio
    ```json
    { "mcpServers": { "socialplug": {
        "command": "npx",
        "args": ["-y", "mcp-remote", "http://127.0.0.1:3000/api/mcp",
                 "--header", "Authorization: Bearer ${MCP_TOKEN}"],
        "env": { "MCP_TOKEN": "..." } } } }
    ```
  - Cowork : utilise les serveurs MCP locaux de Claude Desktop quand la session est liée à ton PC.
- **Garde-fou :** instructions serveur = « toujours montrer un récapitulatif et demander confirmation avant toute action publique (publication, DM, broadcast, pub, suppression) ».

**Outils (≈ 65, version perso) :**

| Groupe | Outils |
|---|---|
| Base | `whoami`, `search`, `fetch` |
| Profils | `list_profiles`, `create_profile`, `update_profile`, `delete_profile` |
| Comptes | `list_accounts`, `get_account`, `get_connect_url`, `connect_telegram`, `connect_bluesky`, `disconnect_account`, `list_whatsapp_templates`, `get_publish_options` |
| Posts & médias | `list_posts`, `get_post`, `create_post`, `update_post`, `publish_post`, `delete_post`, `unpublish_post`, `upload_media` (URL ou chemin local), `list_media`, `delete_media` |
| Messagerie | `list_conversations`, `get_conversation`, `list_messages`, `send_dm`, `send_message`, `sync_conversations` |
| Commentaires | `list_engagement`, `get_engagement_summary`, `reply_to_engagement`, `hide_comment`, `delete_comment`, `mark_engagement_handled`, `sync_engagement` |
| Stats | `get_analytics_summary`, `get_top_posts`, `get_analytics_timeseries`, `get_best_times_to_post`, `get_follower_stats`, `get_analytics_by_account`, `sync_analytics` |
| Automatisations | `create/list/update/delete_comment_automation`, `get_comment_automation_runs`, `create/update_welcome_rule` |
| Campagnes | `preview_broadcast_audience`, `create/list/send/cancel/delete_broadcast`, `get_broadcast_recipients`, `create/list/update/delete_sequence`, `enroll_in_sequence`, `get_sequence_enrollments` |
| Meta Ads | `get_ad_account`, `list_campaigns`, `list_ad_sets`, `list_ads`, `create_campaign`, `create_ad_set`, `create_ad`, `update_campaign/ad_set/ad`, `boost_post`, `get_ads_insights` |
| Système | `get_polling_config`, `update_polling_config`, `get_health` (état des tokens, jobs en échec, dernier passage du relais) |
| **Prompts MCP** | `publish`, `inbox` (non-lus + brouillons de réponse), `report` (bilan + 3 recommandations) |

`upload_media` accepte un **chemin local du PC** : tu peux dire à Claude « publie `C:\Videos\promo.mp4` », sans URL publique de ton côté.

---

## 8. Dashboard (Next.js + shadcn/ui)

| Écran | Contenu |
|---|---|
| **Login** | Mot de passe unique (hash bcrypt en base), session cookie httpOnly de 30 jours, blocage de 15 min après 5 échecs (défaut proposé) |
| **Accueil** | État de santé : comptes (OK, expiré ou à reconnecter), jobs en échec, dernier passage du relais, prochaines publications, commentaires/DM non traités |
| **Calendrier** | Mois / Semaine / Agenda, filtres compte et statut, glisser-déposer pour reprogrammer, couleurs par profil |
| **Composer** | Choix des comptes, texte commun + variantes par réseau, médias (drag & drop → Supabase), aperçu par réseau, options (TikTok confidentialité, YouTube titre/tags/miniature…), brouillon / programmer / publier |
| **Inbox** | Conversations unifiées (IG, FB, WhatsApp, Telegram), indicateur de fenêtre de 24 h, réponses, templates WhatsApp |
| **Commentaires** | File des non-traités, répondre, masquer, supprimer, marquer traité |
| **Stats** | KPI vs période précédente, top posts, séries temporelles, heatmap meilleures heures, abonnés par compte |
| **Automatisations** | Mot-clé → DM, accueil DM, séquences (éditeur d'étapes), messages groupés, journal des déclenchements |
| **Pubs Meta** | Campagnes, ensembles de pub, pubs, insights, boost d'un post |
| **Réglages** | Comptes (connecter/reconnecter), profils, **polling par réseau**, fuseau horaire, MCP (jeton + commandes à copier), relais (état/secret), mot de passe, thème, FR/EN |

---

## 9. Relais Cloudflare Worker (`apps/relay`)

| Route | Rôle |
|---|---|
| `GET /webhooks/meta` | Vérification d'abonnement Meta (`hub.challenge`, `VERIFY_TOKEN`) |
| `POST /webhooks/meta` | Instagram + Facebook + WhatsApp : vérifie `X-Hub-Signature-256`, insère dans `InboundEvent` (Supabase), répond 200 en < 1 s |
| `GET /oauth/:platform` | Page relais HTTPS pour TikTok / Threads : **redirige automatiquement vers `http://localhost:3000/oauth/callback/...`** ✅ (le `state` est vérifié côté PC) |
| `GET /privacy`, `/data-deletion` | Pages légales exigées par Meta et TikTok |

Secrets Worker : `META_APP_SECRET`, `META_VERIFY_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`. Coût : 0 € (offre gratuite à 100 000 requêtes par jour).

---

## 10. Exploitation sous Windows

- **pm2** (`pm2-windows-startup` ou `pm2-installer`) lance `web` et `worker` au démarrage de Windows.
- Le dashboard écoute **uniquement sur 127.0.0.1**.
- **Connexion pg-boss → Supabase :** utiliser le **pooler en mode session (port 5432)** ou la connexion directe. Le mode transaction (6543) casse pg-boss.
- Logs : `pm2 logs`, avec rotation via `pm2-logrotate`.
- **Sauvegarde :** Supabase gratuit n'a pas de sauvegarde planifiée → job hebdomadaire `pg_dump` vers un dossier local, 4 copies conservées (défaut proposé).
- **Notifications** ✅ : notifications Windows (`node-notifier`) émises par le worker + centre de notifications dans le dashboard. Pas d'e-mail ni de Telegram.
- Supabase gratuit met en pause un projet sans activité pendant 7 jours. Le polling le garde actif, mais si le PC reste éteint plus d'une semaine, il faudra le réactiver depuis la console.
- **Mise en veille du PC :** les jobs s'arrêtent. Au réveil, pg-boss reprend les jobs en retard selon la règle de rattrapage.

`.env` (PC) : `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `TOKEN_ENC_KEY`, `MCP_TOKEN`, `DASHBOARD_SESSION_SECRET`, `META_APP_ID/SECRET`, `TIKTOK_CLIENT_KEY/SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `LINKEDIN_CLIENT_ID/SECRET`, `THREADS_APP_ID/SECRET`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TOKEN`, `RELAY_URL`, `MEDIA_ARCHIVE_DIR`, `BACKUP_DIR`.

---

## 11. Prérequis côté plateformes (à faire une seule fois)

| Plateforme | À créer | Mode |
|---|---|---|
| Meta | App « Business » : Facebook Login, Instagram Graph, Messenger, WhatsApp, Marketing API ; webhooks → URL du Worker | **Développement** (tu es admin de l'app, donc pas d'App Review) |
| WhatsApp | Compte WhatsApp Business + **numéro dédié** (pas utilisé dans l'appli WhatsApp) + token d'utilisateur système | — |
| TikTok | App développeur, produit Content Posting (upload en brouillon), redirect = URL du Worker | Sandbox / non audité |
| Google | Projet Cloud, YouTube Data API v3, écran de consentement | **Production sans vérification** ✅ (avertissement « app non vérifiée » une fois, token durable) |
| LinkedIn | App + produit « Share on LinkedIn » + « Sign In with OpenID » | Sans validation |
| Threads | Use case Threads dans l'app Meta, redirect = URL du Worker | Testeur |
| Bluesky | Mot de passe d'application dans les réglages Bluesky | — |
| Telegram | Bot via @BotFather, ajouté en admin du canal | — |
| Cloudflare | Compte gratuit + `wrangler deploy` (URL `*.workers.dev`, pas besoin de domaine) | — |
| Supabase | Projet gratuit, bucket `media` | — |

---

## 12. Décisions complémentaires

| Sujet | Décision |
|---|---|
| PC éteint à l'heure d'un post | ✅ Toujours publier au réveil |
| Alertes | ✅ Notification Windows + dashboard |
| Connexion Instagram | ✅ Facebook Login (tokens de Page durables) |
| Google / YouTube | ✅ App en Production sans vérification |
| Page OAuth relais | ✅ Redirection automatique vers localhost |
| Médias après publication | ✅ Copie gardée sur le PC, suppression de Supabase |
| Nom du projet | ❓ « SocialPlug » provisoire, à choisir |
| Profils (groupes de comptes) | Pas de préférence → **défaut proposé : oui**, un profil par défaut créé automatiquement |
| Sauvegarde | Pas de préférence → **défaut proposé : `pg_dump` hebdomadaire, 4 copies** (dossier à indiquer) |
| Langue du dashboard | Pas de préférence → **défaut proposé : FR seul**, i18n prête pour ajouter EN |
| Jetons MCP | Pas de préférence → **défaut proposé : un seul jeton** |
| Sécurité du login | Pas de préférence → **défaut proposé : session de 30 jours, blocage après 5 échecs** |

## 13. Ordre de construction proposé

| Étape | Livrable |
|---|---|
| 1 | Monorepo, Prisma + Supabase, crypto des tokens, pm2, login du dashboard |
| 2 | Adaptateurs Telegram + Bluesky (les plus simples) + publication programmée de bout en bout + calendrier + composer |
| 3 | Serveur MCP (outils de base) + branchement Claude Desktop/Code → **premier test réel depuis Claude** |
| 4 | Meta : Instagram + Facebook (publication, stats, commentaires) + relais Cloudflare |
| 5 | Inbox (IG, FB, Telegram) + WhatsApp via le relais |
| 6 | Automatisations : mot-clé → DM, accueil, séquences, messages groupés |
| 7 | YouTube, LinkedIn, Threads, TikTok (brouillon) |
| 8 | Stats complètes + Meta Ads |
