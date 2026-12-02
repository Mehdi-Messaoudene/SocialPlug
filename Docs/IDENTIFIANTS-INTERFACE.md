# Identifiants directement dans SocialPlug — 18 octobre 2026

Demande : saisir les identifiants depuis la plateforme au lieu de modifier .env.

## Utilisation

1. Ouvrir http://127.0.0.1:3000/settings#integration-settings et se connecter.
2. Dans **Identifiants des applications**, sélectionner le fournisseur, saisir les champs puis **Enregistrer les identifiants**.
3. Copier les adresses de retour affichées dans la console du fournisseur, puis utiliser **Comptes sociaux → Autoriser sur le réseau**.

| Configuration | Champs disponibles |
|---|---|
| Meta (Facebook et Instagram) | ID et secret d’application |
| YouTube / Google | ID et secret du client OAuth |
| LinkedIn | ID et secret du client OAuth |
| Threads | ID et secret d’application |
| TikTok | Clé et secret client |
| Stockage Supabase | URL du projet, clé de service, bucket privé |
| Relais public | Adresse HTTPS du relais déjà déployé |

Telegram, Bluesky et WhatsApp conservent leurs champs directs dans **Comptes sociaux**. Les identifiants restent fournis par vos applications développeur ; leur saisie n’ouvre pas automatiquement une session sociale. L’autorisation du compte reste distincte.

## Enregistrement et modification

Les données sont chiffrées AES-256-GCM dans Setting sous des clés réservées integration:*. L’AAD lie chaque enveloppe à son groupe. La clé maître locale déjà générée à l’installation reste hors de la base. Aucun identifiant saisi n’est écrit dans .env ni dans le journal Excel.

Les secrets enregistrés restent vides dans les champs et sont signalés comme présents. Laisser le champ secret vide le conserve ; saisir une nouvelle valeur le remplace. Les identifiants publics et URL restent visibles pour correction. Les mises à jour concurrentes sont sérialisées par groupe pour éviter de perdre un champ.

**Effacer cette configuration** demande une confirmation. L’effacement désactive également l’ancienne valeur d’environnement pour ce groupe ; les comptes déjà connectés se gèrent séparément. Toute modification pertinente des clés ou du retour invalide les états OAuth encore en attente. Une enveloppe corrompue est signalée et peut être réinitialisée.

Le web et le worker relisent les réglages avant chaque utilisation : nouveaux retours OAuth, échange/renouvellement des jetons, upload/signature/nettoyage des médias. Les valeurs d’environnement d’une ancienne installation restent compatibles tant que le groupe n’a pas été enregistré ; l’interface devient prioritaire ensuite.

La route privée /api/integrations exige une session propriétaire ; les écritures contrôlent l’origine. Les réponses sont non mises en cache et contiennent uniquement identifiants publics, indicateurs de présence et adresses de retour. Aucun outil MCP ne permet de lire les secrets d’applications.

## Exploitation

Ce formulaire gère les identifiants applicatifs et le stockage. La base locale, la clé maître, les sessions et le jeton MCP continuent d’être initialisés par l’installation. Le déploiement du relais Cloudflare et ses secrets hébergés restent une opération séparée ; enregistrer son URL ne déploie pas de Worker et ne change pas la base vers Supabase. Aucun compte ni abonnement externe n’est créé automatiquement.

Conserver la clé maître dans une sauvegarde privée avec les données ; elle reste nécessaire pour relire les enveloppes après restauration.

## Validation

- **78 tests réussis** sur onze fichiers, dont douze nouveaux cas pour les identifiants : chiffrement intégral, DTO sans secret, secret vide conservé, mises à jour concurrentes, reprise de l’environnement sans écriture, effacement, validation des URL/champs, liaison AAD, invalidation d’état, échange OAuth/refresh, retours via relais et stockage/signature.
- **Six parcours Playwright réussis**, dont saisie des identifiants Meta, rechargement, champ secret vide, préparation OAuth, refus sans session et origine différente, annulation/confirmation de l’effacement et viewport mobile.
- TypeScript, build web/worker/MCP/relais et pont stdio MCP réussis. Aucun nouveau paquet externe, schéma ni migration nécessaire ; 31 tables/RLS et quatre migrations conservées.
- Installation relancée sur http://127.0.0.1:3000 ; health 200, worker en ligne, sept configurations disponibles, zéro erreur JavaScript/console et aucun débordement horizontal observé à 390 px. Le fichier .env est inchangé, vérifié par empreinte.

Environnement UI : Windows, Chromium, desktop 1440 × 900/1000 et mobile 390 × 844. Browser plugin not available ; Playwright du projet utilisé. Identité de page, contenu, absence d’overlay, interactions et captures contrôlés. Captures ouvertes : %TEMP%/socialplug-qa/integrations-desktop.png et integrations-mobile.png (fixtures), integrations-local-desktop.png et integrations-local-mobile.png (formulaire réel vide).

Les tests d’intégration utilisent PostgreSQL local et des transports fournisseurs simulés. Aucune clé réelle saisie ni connexion sociale effectuée. Le relais n’a pas été déployé ; l’enregistrement des champs ne valide pas les permissions ou quotas réels du fournisseur.

Analyse et valeur ajoutée : le même coffre sert aux autorisations du dashboard et aux renouvellements/uploads du worker, sans redémarrage ni édition manuelle de fichier. Les DTO publics indiquent seulement la présence d’un secret ; la clé maître reste séparée de la base. L’utilisateur peut corriger ou effacer sa configuration sans exposer la valeur précédente. La table Setting et le chiffrement existant sont réutilisés, avec verrou transactionnel par groupe.

Travail local, sans commit/push ni déploiement. Journal Excel cumulatif et base de connaissances actualisés.
