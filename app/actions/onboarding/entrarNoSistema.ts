"use server";

/**
 * O fim do início curto: grava se a pessoa viu o assistente responder e abre o sistema na
 * guia. Quem entra sem testar não perde o passo — ele fica pendente na guia, com a mesma
 * conversa de prova ali dentro.
 */
import { audit } from "@/lib/audit";

import { OnboardingError, patchOnboardingState, requireOnboardingCtx } from "./_shared";
import { finishOnboarding, type FinishOnboardingResult } from "./finishOnboarding";

async function gravarTeste(respondeu: boolean): Promise<void> {
  const ctx = await requireOnboardingCtx();
  await patchOnboardingState(ctx.orgId, { teste: respondeu ? { respondeu: true } : { skipped: true } });
  await audit({
    action: respondeu ? "onboarding.agente_testado" : "onboarding.agente_teste_pulado",
    actorUserId: ctx.userId,
    organizationId: ctx.orgId,
    ...(respondeu ? { metadata: { respondeu } } : {}),
  });
}

export async function entrarNoSistema(respondeu: boolean): Promise<FinishOnboardingResult> {
  try {
    await gravarTeste(respondeu);
  } catch (err) {
    if (err instanceof OnboardingError) return { ok: false, error: err.code === "auth_required" ? "auth_required" : "db_error" };
    throw err;
  }
  return finishOnboarding();
}

/** Já dentro do sistema: a pessoa pulou a prova no início e a fez pela guia. */
export async function marcarAssistenteVisto(): Promise<{ ok: boolean }> {
  try {
    await gravarTeste(true);
    return { ok: true };
  } catch (err) {
    if (err instanceof OnboardingError) return { ok: false };
    throw err;
  }
}
