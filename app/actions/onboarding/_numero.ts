import { ativarAgenteDoOnboarding } from "@/lib/ai/agents/ativar-agente-do-onboarding";
import { audit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";

import { patchOnboardingState, type OnboardingCtx } from "./_shared";

/** O número conectado, registrado do mesmo jeito pelo wizard e pela guia de início. */
export async function registrarNumeroConectado(ctx: OnboardingCtx, sessionName: string, status: string): Promise<void> {
  await patchOnboardingState(ctx.orgId, {
    whatsapp: { session_name: sessionName, status },
  });
  // resource_id column in api_audit_log is uuid — sessionName is a text
  // identifier (e.g. "org_988371bf"), not a uuid. Pass it via metadata.
  await audit({
    action: "onboarding.whatsapp_configured",
    actorUserId: ctx.userId,
    organizationId: ctx.orgId,
    resourceType: "channel_session",
    metadata: { session_name: sessionName, status },
  });
  // Quem pulou o telefone, treinou o agente e VOLTOU do fim do wizard para
  // conectar: o agente já existe em rascunho e entra no ar agora. Na ordem
  // normal (telefone antes de treinar) ainda não há agente e nada acontece.
  if (status === "WORKING") {
    await ativarAgenteDoOnboarding(createAdminClient(), ctx.orgId, ctx.userId, {
      origem: "onboarding_telefone",
    });
  }
}
