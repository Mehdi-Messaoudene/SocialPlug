# Favicon et application installable

Ajout du 19 octobre 2026. SocialPlug possède une favicon de prise blanche sur fond bleu et peut être installé depuis Chrome ou Edge.

## Utilisation sur ce PC

1. Ouvrir https://socialplug.fleetoradz.com et actualiser la page.
2. Se connecter, puis ouvrir **Réglages → Installer SocialPlug**.
3. Cliquer sur **Installer l’application** lorsque le navigateur le propose, puis confirmer dans sa fenêtre. Le bouton d’installation de la barre d’adresse ou du menu du navigateur permet aussi cette opération.
4. Ouvrir ensuite SocialPlug depuis les applications du PC : l’interface dispose d’une fenêtre dédiée et conserve la même authentification.

L’affichage du bouton dépend du navigateur et de son état d’installation. Une installation déjà effectuée ou précédemment refusée peut modifier les propositions du navigateur. L’installation Windows elle-même reste une action de l’utilisateur.

Le PC, PostgreSQL et les services SocialPlug doivent fonctionner pour accéder aux comptes et publications. Le domaine reste accessible uniquement depuis ce PC avec la configuration HTTPS locale actuelle. L’installation PWA ne rend pas l’application publique et ne prolonge pas le certificat TLS.

## Hors connexion et données privées

Après une première visite réussie, le service worker conserve uniquement la page publique `offline.html`, la favicon et les icônes. Une navigation sans réseau ou recevant 502/503/504 affiche une page française d’indisponibilité avec **Réessayer**. Ce lien retrouve l’accueil lorsque le serveur est revenu.

Les pages authentifiées, réponses API, retours OAuth et publications ne sont jamais enregistrés dans le cache du service worker. Les API, OAuth, requêtes externes et mutations ne sont pas interceptés. Aucune publication ni saisie hors connexion n’est mise en attente.

## Implémentation et maintenance

- `apps/web/src/app/manifest.ts` : nom, langue, fenêtre autonome, portée et démarrage `/`, icônes 192/512 et maskable.
- `apps/web/src/app/layout.tsx` : favicon ICO/SVG, Apple Touch 180, manifeste et couleur du navigateur.
- `apps/web/src/components/pwa-provider.tsx` : enregistrement en production et contexte du dialogue d’installation natif. Aucun paquet PWA supplémentaire.
- `apps/web/src/components/features/pwa-install.tsx` : accès à l’installation dans Réglages ; indications si aucun dialogue n’est disponible.
- `apps/web/public/sw.js` : liste explicite de fichiers publics, repli de navigation, suppression des anciens caches SocialPlug uniquement. Incrémenter `socialplug-pwa-static-v1` lors d’une mise à jour des ressources précachées afin de les renouveler.
- `apps/web/next.config.ts` : service worker non stocké dans le cache HTTP, portée autorisée `/`.
- `apps/web/public/icons/socialplug.svg` et `scripts/generate-pwa-icons.py` : dessin natif et génération ICO/PNG avec Pillow, sans dépendance ajoutée au produit. Exécuter `python scripts/generate-pwa-icons.py` pour régénérer les images.
- `tests/e2e/pwa.spec.ts` : manifeste, dimensions PNG, critères Chromium, rendu bureau/mobile, cache limité aux fichiers publics, coupure puis reprise, API hors connexion sans fausse réponse HTML.

Référence officielle consultée : [Next.js 15 — Progressive Web Applications](https://nextjs.org/docs/15/app/guides/progressive-web-apps). La stratégie de cache restreinte est propre à SocialPlug et conserve les contrôles d’authentification et d’origine existants.

## Vérifications du 19 octobre 2026

Typecheck et compilation complète réussis. Suite préparée avec `pnpm test:prepare` : 85 tests sur 13 fichiers réussis, puis huit parcours Chromium sur base isolée. Deux parcours PWA vérifient les critères réels du navigateur et le cycle refus/acceptation du bouton avec dialogue natif simulé. Le test hors connexion constate une erreur réseau pour l’API, une page publique de repli, puis le retour à l’accueil authentifié.

Contrôle supplémentaire sur https://socialplug.fleetoradz.com/login : HTTP 200, contexte sécurisé, manifeste sans erreur, aucun critère d’installation manquant selon Chromium, service worker contrôlant la page, aucune erreur console ou JavaScript. Rendu inspecté à 1440 × 900 et 390 × 844 dans la recette ; captures sous `%TEMP%/socialplug-qa/` (pwa-settings-desktop.png, pwa-settings-mobile.png, pwa-offline-mobile.png). Le contrôle HTTPS a sa propre capture pwa-live-https.png à 1280 × 720. Page identifiable, contenu visible, absence d’overlay et reprise après clic sur Réessayer vérifiés. Browser plugin non disponible ; suite Playwright existante utilisée.

La première exécution de la suite sur l’état de recette antérieur a rencontré un arrêt de worker Vitest, puis une erreur du test de file pg-boss. Après la préparation prévue dans le README, la suite complète passe. Aucun changement métier n’a été effectué pour contourner ces échecs.

Le web local a été relancé après compilation. L’installation native Windows, Safari, Firefox et un redémarrage du PC ne sont pas qualifiés par cette intervention. Aucun changement DNS, .env ou schéma de données ; aucun déploiement, commit ou push.
