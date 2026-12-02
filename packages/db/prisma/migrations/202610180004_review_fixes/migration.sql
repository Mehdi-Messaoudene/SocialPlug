-- Échéance persistante pour la cadence des diffusions, même après redémarrage.
ALTER TABLE "Broadcast" ADD COLUMN "nextSendAt" TIMESTAMP(3);
