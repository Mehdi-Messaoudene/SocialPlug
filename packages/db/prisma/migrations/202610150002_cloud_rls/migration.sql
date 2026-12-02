-- Sur Supabase, bloquer la lecture directe par les rôles API anon/authenticated.
-- Le backend utilise le propriétaire Postgres. Aucune politique publique.
ALTER TABLE "Profile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Post" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PostMedia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PostTarget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PollingConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Setting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LoginGuard" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkerHeartbeat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX "Profile_single_default" ON "Profile" ("isDefault") WHERE "isDefault" = true;
ALTER TABLE "PollingConfig" ADD CONSTRAINT "PollingConfig_positive_interval" CHECK ("intervalMinutes" > 0);
