import { notFound } from "next/navigation";
import { getDb } from "@socialplug/db";
import { getSettings, publicView } from "@socialplug/core";
import { requireSession } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import {
  OperationsProvider,
  ApprovalSummary,
  ActionButton,
} from "@/components/features/operations";
export const dynamic = "force-dynamic";
export default async function ReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;
  const [approval, settings] = await Promise.all([
    getDb().actionApproval.findUnique({ where: { id } }),
    getSettings(),
  ]);
  if (!approval) notFound();
  const payload = approval.payload as Record<string, any>;
  return (
    <AppShell active="review" {...settings}>
      <div className="page-heading left">
        <h1>Vérifier une action</h1>
        <p>Demande préparée depuis le dashboard ou votre client MCP.</p>
      </div>
      <OperationsProvider>
        <section className="panel">
          <ApprovalSummary
            preview={publicView({
              operation: approval.operation,
              summary: payload.snapshot,
              input: payload.input,
            })}
          />
          {approval.consumedAt ? (
            <p>Cette confirmation a déjà été utilisée.</p>
          ) : approval.expiresAt < new Date() ? (
            <p>Cette confirmation a expiré. Préparez un nouvel aperçu.</p>
          ) : (
            <ActionButton
              operation="confirm_action"
              input={{ approvalId: approval.id, confirmation: "CONFIRMER" }}
              label="Confirmer l’action"
              variant="default"
            />
          )}
        </section>
      </OperationsProvider>
    </AppShell>
  );
}
