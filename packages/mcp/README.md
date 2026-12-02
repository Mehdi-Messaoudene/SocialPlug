# MCP SocialPlug

SDK MCP officiel : Streamable HTTP sur /api/mcp avec MCP_TOKEN, pont stdio dist/bridge.js. 86 outils typés et trois prompts (publish, inbox, report) appellent packages/core.

Les actions publiques produisent un aperçu immuable et approvalId. confirm_action exige confirmation: CONFIRMER, une approbation non expirée et un instantané toujours valide. Les instructions du serveur imposent de présenter l’aperçu à l’utilisateur ; une demande d’outil ne vaut pas accord humain.

Build : pnpm --filter @socialplug/mcp build. Test stdio → HTTP : pnpm mcp:check. Configuration Claude Code ajoutée dans .mcp.json ; conversation cliente non exécutée. Voir Docs/CONNEXIONS.md à la racine pour Desktop et les raccordements.
