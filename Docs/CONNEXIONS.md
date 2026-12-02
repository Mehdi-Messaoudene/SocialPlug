# Connexions et exploitation — SocialPlug 0.2

État au 18 octobre 2026 : code des lots 1 à 8 disponible localement. Les identifiants d’applications se saisissent maintenant dans le dashboard ; aucun compte social réel n’a été connecté pendant la recette. Les parcours locaux et les contrats simulés ne sont pas une validation des droits de vos applications développeur.

## Identifiants directement dans la plateforme

Ouvrir **Réglages → Identifiants des applications** : choisir Meta, YouTube, LinkedIn, Threads, TikTok, stockage Supabase ou relais, puis saisir et enregistrer les champs. Les valeurs sont chiffrées dans la base ; aucun secret déjà enregistré n’est retourné au navigateur. Un secret laissé vide est conservé. L’effacement demande confirmation et désactive aussi un ancien repli vers l’environnement. Les nouvelles valeurs sont relues par le web et le worker sans redémarrage.

Les noms techniques ci-dessous désignent les champs historiques des fournisseurs ; leur présence dans .env n’est plus nécessaire. Après enregistrement, autoriser le compte dans **Comptes sociaux**. Telegram, Bluesky et WhatsApp disposent déjà de leurs formulaires de connexion. Les adresses de retour OAuth à copier dans les consoles fournisseurs sont affichées dans la plateforme. Voir [le guide et la validation](IDENTIFIANTS-INTERFACE.md).

## Comptes sociaux

Les connexions se font dans **Réglages → Comptes sociaux**. Les jetons sont validés auprès du fournisseur avant enregistrement, puis chiffrés AES-GCM. Ne collez aucun secret dans un chat ni un document de la base.

| Réseau | Configuration locale / prérequis | Capacités livrées |
|---|---|---|
| Telegram | Token BotFather, identifiant du canal/groupe ; bot administrateur du canal | Texte, photo/vidéo, groupes de médias ; DM par getUpdates. Un bot ne peut pas initier un dialogue avec un inconnu. |
| Bluesky | Identifiant et mot de passe d’application | Posts texte, jusqu’à 4 images ou une vidéo MP4, réponses, notifications, compteurs et abonnés. Connexion aux PDS hébergés par Bluesky ; pas de PDS arbitraire. |
| Facebook / Instagram | META_APP_ID, META_APP_SECRET, application Meta et autorisations de Pages/Instagram/messagerie/statistiques/Ads correspondant aux fonctions utilisées | Pages et comptes Instagram Pro liés découverts après OAuth, publication, commentaires, inbox et mesures disponibles selon permissions. Instagram ne permet pas de supprimer un post via cet adaptateur. |
| WhatsApp | Numéro dédié Cloud API, token système et identifiant Business dans les réglages ; relais obligatoire | Réception via webhook signé ; texte dans la fenêtre de 24 h, template approuvé hors fenêtre. Paramètres textuels de templates dans l’interface ; composants avancés via MCP. |
| YouTube | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET ; API YouTube et scopes upload/lecture/commentaires | Upload reprenable, titre/tags/confidentialité/contenu enfants, miniature, commentaires, statistiques et abonnés disponibles. La publication peut rester privée selon le statut de l’application Google. |
| LinkedIn | LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET ; OpenID/profile et w_member_social ; version configurable | Publication sur profil personnel, texte et un média image/vidéo ; suppression propre. Pas de statistiques personnelles ni inbox via cet adaptateur. Reconnexion requise à expiration. |
| Threads | THREADS_APP_ID, THREADS_APP_SECRET, RELAY_URL ; scopes Threads nécessaires | Texte, images/vidéos/carrousels, réponses, mesures disponibles ; échange de jeton longue durée et renouvellement. |
| TikTok | TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, RELAY_URL ; video.upload et autorisations lecture utiles | OAuth PKCE, upload direct **en brouillon** vers l’inbox TikTok. État UPLOADED distinct d’une publication publique. Finalisation dans l’application TikTok. |

Les quotas, permissions, versions et validations des applications ne sont pas figés par l’ancien document d’architecture. Ils doivent être confirmés dans chaque console fournisseur lors du raccordement. Le code ne contourne pas une App Review ni une restriction de compte.

Les médias importés sont copiés dans l’archive locale immédiatement (128 Mo maximum par fichier dans cette version). Les copies Supabase sont créées à la publication quand le fournisseur exige une URL ; elles sont supprimées après délivrance de toutes les cibles, avec reprise du nettoyage si nécessaire. L’original local reste conservé. Les importations par URL nécessitent une liste MEDIA_SOURCE_HOSTS explicite.

## Supabase et relais Cloudflare

Option sans abonnement : un proxy HTTPS local (`scripts/local-https.cjs`, `scripts/enable-local-https.ps1`, `scripts/import-local-certificate.ps1`) sert SocialPlug sous un sous-domaine personnel avec un certificat existant et une association hosts sur le PC. Ce nom local ne reçoit pas les webhooks depuis Internet. Les valeurs de retour ci-dessous correspondent au mode HTTP initial ; après activation, l'interface affiche l'origine HTTPS définie par pm2.

1. Pour le stockage, saisir l’URL du projet, la clé de service et le bucket dans **Réglages → Identifiants des applications → Stockage des médias**. La base locale existante reste utilisable ; aucun changement de connexion de base n’est effectué par ce formulaire. Une migration de la base vers Supabase reste une opération d’exploitation séparée (connexion directe ou pooler **session**, jamais 6543).
2. Exécuter `pnpm db:deploy` puis `pnpm db:seed` sur la base cible. Les 31 tables applicatives utilisent RLS sans politique publique ; le backend utilise son rôle propriétaire. Conserver TOKEN_ENC_KEY localement, avec une sauvegarde privée.
3. Créer le bucket privé `media` (ou SUPABASE_MEDIA_BUCKET). Les URL signées de lecture expirent ; la service key n’est jamais envoyée au navigateur.
4. Le Worker compilé est `apps/relay/dist/worker.js` ; sa source et sa configuration Wrangler sont dans `apps/relay/`. Fournir les secrets META_APP_SECRET, META_VERIFY_TOKEN, SUPABASE_URL et SUPABASE_SERVICE_KEY avec Wrangler. Le déploiement reste une opération explicite distincte.
5. Configurer le webhook Meta sur `https://votre-relais/webhooks/meta`. Le corps original est vérifié en HMAC-SHA256, puis enregistré avec une empreinte de déduplication. Sans stockage réussi, le relais répond 503 pour permettre une nouvelle livraison.
6. Saisir l’adresse du relais dans **Réglages → Identifiants des applications → Relais public**, puis recopier les URI OAuth affichées dans les consoles fournisseurs.

| Plateforme | URI de retour par défaut |
|---|---|
| Facebook | http://127.0.0.1:3000/oauth/callback/facebook |
| Instagram via Facebook Login | http://127.0.0.1:3000/oauth/callback/instagram |
| YouTube | http://127.0.0.1:3000/oauth/callback/youtube |
| LinkedIn | http://127.0.0.1:3000/oauth/callback/linkedin |
| Threads | https://votre-relais/oauth/threads |
| TikTok | https://votre-relais/oauth/tiktok |

Le relais redirige vers **127.0.0.1**, afin de conserver le même hôte que le dashboard et les cookies. Les `state` sont aléatoires, limités à 10 minutes, consommés une seule fois ; le verifier PKCE reste chiffré côté PC. Les pages `/privacy` et `/data-deletion` sont des informations personnelles de base, à adapter au compte et à l’usage avant exposition.

## MCP et clients Claude

Endpoint : `http://127.0.0.1:3000/api/mcp`, Streamable HTTP stateless avec SDK officiel, jeton Bearer MCP_TOKEN. Les clients doivent demander une confirmation humaine avant `confirm_action` ; les actions publiques produisent d’abord un récapitulatif immuable, valable 10 minutes et à usage unique.

Le projet contient `.mcp.json`, ajouté par `claude mcp add --scope project --transport stdio socialplug`. Il lance Node avec le `.env` local et le pont compilé, sans recopier de secret. Claude Code peut demander sa validation habituelle à l’ouverture du projet. Le pont a été testé avec un client MCP réel ; aucune conversation avec un modèle Claude n’a été lancée dans cette session.

Pour Claude Desktop, fusionner cette entrée dans `mcpServers` du fichier de configuration existant, en conservant les autres serveurs :

```json
{
  "socialplug": {
    "command": "node",
    "args": [
      "--env-file=C:/chemin/vers/SocialPlug/.env",
      "C:/chemin/vers/SocialPlug/packages/mcp/dist/bridge.js"
    ]
  }
}
```

Le fichier Claude Desktop n’a pas été modifié automatiquement. Cowork dépend de la liaison au PC et des serveurs effectivement disponibles dans ce client ; sa disponibilité n’a pas été validée ici.

Vérification indépendante : `pnpm mcp:check` teste stdio → HTTP → services métier et les prompts publish/inbox/report. Aucun texte, message ou contenu public n’est envoyé par cette vérification.

## Windows et données

`scripts/start-local.ps1` démarre le cluster local lorsqu’il est présent puis les process pm2 dans `.local/pm2`. `scripts/stop-local.ps1` retire uniquement les deux process de l’application. La rotation pm2-logrotate est configurée à 10 Mo, sept copies compressées.

`scripts/enable-autostart.ps1` et `disable-autostart.ps1` gèrent une tâche **SocialPlug-Local** pour le compte Windows courant, avec contrôle du dossier et fenêtre masquée. La présence de la tâche ne prouve pas un redémarrage Windows testé ; voir le rapport de validation pour l’état réellement observé.

Sauvegarde manuelle : `pnpm backup`. Le worker programme aussi pg_dump le dimanche à 03:00 (Africa/Algiers), quatre dumps conservés. PG_DUMP_PATH permet de choisir un binaire compatible avec la version du serveur Supabase. La clé TOKEN_ENC_KEY doit être sauvegardée séparément et en privé.

Restauration de recette locale : `node scripts/verify-backup.mjs chemin/vers/sauvegarde.dump`. La commande crée **socialplug_restore_test** et refuse d’écraser une base existante ; elle ne remplace pas socialplug_dev ni la base cloud. Une recette réelle de restauration a été exécutée dans cette base isolée.

## Sources officielles consultées

- [Telegram Bot API](https://core.telegram.org/bots/api)
- [Bluesky : posts](https://github.com/bluesky-social/bsky-docs/blob/main/docs/tutorials/creating-a-post.mdx) et [vidéos](https://bsky.network/docs/about-bluesky-content/video/)
- [YouTube : protocole reprenable](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)
- [TikTok : upload vers les brouillons](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video)
- [LinkedIn Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-06)
- [Collections Meta officielles](https://www.postman.com/meta) ; certaines pages developers.facebook.com n’étaient pas accessibles à l’outil Web. Les capacités réelles et noms des métriques restent à vérifier avec les applications et jetons de chaque compte.
- [SDK MCP officiel](https://ts.sdk.modelcontextprotocol.io/server), [Supabase Storage](https://supabase.com/docs/guides/storage), [pg-boss](https://pgboss.io/introduction).

## Retour après autorisation — correction du 25 octobre 2026

Le cookie de session utilise désormais SameSite=Lax pour les navigations GET de retour depuis un fournisseur OAuth. HttpOnly, Secure en HTTPS, l'authentification serveur et le contrôle d'origine des mutations sont conservés. Le réglage Strict précédent pouvait conduire à la page de connexion dans la chaîne fournisseur → callback → réglages. Une session déjà ouverte conserve ses anciens attributs : se déconnecter puis se reconnecter une fois à https://socialplug.fleetoradz.com avant de relancer l'autorisation. Voir [la définition de SameSite](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#samesitesamesite-value).

Les réglages affichent maintenant le résultat du raccordement. En cas d'échec, le callback transmet uniquement une raison issue d'une liste fermée : refus, autorisation expirée ou déjà utilisée, configuration incomplète, réseau inaccessible/refusé, aucune Page accessible ou aucun compte Instagram professionnel lié. Les messages bruts du fournisseur, codes OAuth et jetons ne sont pas reflétés dans l'interface ou la redirection. Meta ne produit plus de succès lorsqu'aucun compte du type demandé n'est découvert.

La régression est testée avec un document sur localhost qui renvoie vers le callback de 127.0.0.1, deux sites distincts pour SameSite. Le contrôle avant correction aboutissait à /login ; le contrôle après correction reste dans les réglages. Les scénarios Meta sans Page, sans Instagram et avec Page/Instagram valides sont testés avec un transport simulé sur la base de tests isolée. Ces contrôles ne constituent pas une autorisation réelle auprès de Meta.

## Niveaux d'accès et connexion en un clic - 29 novembre 2026

Dans **Comptes sociaux**, choisir le profil puis cliquer sur **Connecter Facebook**, **Connecter Instagram**, **Connecter YouTube**, **Connecter LinkedIn**, **Connecter Threads** ou **Connecter TikTok**. Un compte déjà connecté au profil affiche **Reconnecter**. La connexion et le mot de passe restent sur la page officielle du réseau. Les formulaires Telegram, Bluesky et WhatsApp restent dans **Autres réseaux (jeton ou mot de passe d'application)**.

Le niveau `publish` est le défaut du dashboard, des services et du MCP `get_connect_url`. **Options avancées**, replié au départ, propose **Accès complet Meta (messages Facebook et publicités)** pour demander `full`. Les clients existants peuvent toujours demander `basic` ou `full` ; les autres réseaux ignorent le niveau.

| Réseau | `basic` (inchangé) | `publish` (défaut) | `full` (inchangé) |
|---|---|---|---|
| Facebook | pages_show_list, pages_read_engagement, business_management | basic + pages_manage_posts | publish + pages_messaging, ads_read, ads_management |
| Instagram via Facebook Login | pages_show_list, pages_read_engagement, business_management, instagram_basic | basic + instagram_content_publish, instagram_manage_comments, instagram_manage_messages | Identique à publish |

Les permissions doivent être disponibles dans l'application Meta et consenties par l'utilisateur. Le bouton ne modifie aucune console fournisseur. La découverte Facebook seule exclut les données Instagram.

Les badges **Actif**, **Expire bientôt** (sept jours ou moins) et **Expiré** indiquent l'état connu. Une fois par période de 24 heures, le worker tente le renouvellement des comptes CONNECTED dont l'expiration est connue et proche, via le mécanisme existant. Sans renouvellement possible ou en cas d'échec, une notification **account_expiring** invite à reconnecter le compte, au maximum une fois par compte et date d'expiration, même après lecture ou redémarrage. Aucun renouvellement universel n'est garanti : Meta peut nécessiter un nouveau consentement ; les jetons sans date connue ne déclenchent pas d'alerte. Le marqueur quotidien et la déduplication sont persistants, sans migration.


business_management, également listé par le guide de démarrage Meta pour ce parcours, est ajouté à la demande de base et complète. Le parcours complet Instagram ne demande pas pages_manage_posts. Le contrôle natif du PC ne disposait pas de son service local et aucun navigateur n'était exposé à la session : les modifications de la console ont été effectuées par l'utilisateur et observées sur ses captures.

Après actualisation des réglages, fermer l'ancien dialogue OAuth et générer une nouvelle autorisation. Les liens déjà ouverts conservent leurs anciennes permissions. Référence : [collection Instagram officielle Meta](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-b9dac9f7-5415-4659-bcfd-795298a07e91). La connexion réelle et la correction des droits dans Meta restent à valider avec l'utilisateur.
