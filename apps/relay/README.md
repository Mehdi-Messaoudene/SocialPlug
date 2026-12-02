# Relais Cloudflare

Worker construit par esbuild : vérification Meta GET, HMAC SHA-256 du corps brut POST, limite 1 Mo, insertion dédupliquée InboundEvent via Supabase REST et 503 pour nouvelle livraison si stockage indisponible. Redirections OAuth TikTok/Threads fixes vers 127.0.0.1.

Secrets Cloudflare : META_APP_SECRET, META_VERIFY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Voir Docs/CONNEXIONS.md à la racine et wrangler.toml. Aucun secret dans le bundle. Build et contrats testés ; aucun déploiement ou webhook fournisseur réel. Adapter les pages confidentialité/suppression avant usage public.
