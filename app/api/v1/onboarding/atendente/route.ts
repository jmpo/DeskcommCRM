/**
 * POST /api/v1/onboarding/atendente — deixa pronto o atendente que a pessoa vai ver
 * responder no segundo passo do início curto (`lib/onboarding/preparar-atendente.ts`).
 *
 * É rota, e não server action, de propósito: as actions de uma aba rodam em FILA, e a IA
 * leva alguns segundos para escrever o texto. Numa action, "Entrar no meu sistema" ficaria
 * esperando por ela.
 */
import { randomUUID } from "node:crypto";

import { OnboardingError } from "@/app/actions/onboarding/_shared";
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { prepararAtendente } from "@/lib/onboarding/preparar-atendente";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(): Promise<Response> {
  const recusa = await requireSupportWrite();
  if (recusa) return recusa;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "ai_agents", allowPlatformAdmin: true });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId });

  try {
    const r = await prepararAtendente(createAdminClient(), getRequestPool(), {
      orgId: auth.org.orgId,
      orgName: auth.org.name,
      userId: auth.user.id,
      requestId,
    });
    if (!r.ok) return fail("internal_error", "Não foi possível preparar o assistente.", 503, { requestId, details: { motivo: r.motivo } });
    return ok({ agente_id: r.agenteId, versao_id: r.versaoId }, { requestId });
  } catch (err) {
    if (!(err instanceof OnboardingError)) throw err;
    return fail("internal_error", "Não foi possível preparar o assistente.", 500, { requestId });
  }
}
