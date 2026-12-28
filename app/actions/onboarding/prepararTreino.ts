"use server";

/**
 * O passo "Treinar" pede o rascunho do treino ao abrir (fork, `lib/onboarding/treino.ts`).
 *
 * Fica guardado em `onboarding_state.treino`: recarregar a tela não paga outra chamada, e mudar o
 * que o negócio faz pede uma nova. `null` = não há o que mostrar, e a tela segue como sempre foi.
 */
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { escreverTreino, type Treino } from "@/lib/onboarding/treino";

import { idiomaDaEmpresa, loadOnboardingState, OnboardingError, patchOnboardingState, requireOnboardingCtx } from "./_shared";

export async function prepararTreino(): Promise<Treino | null> {
  try {
    const ctx = await requireOnboardingCtx();
    const { state } = await loadOnboardingState(ctx.orgId);
    const oQueFaz = state.welcome?.o_que_faz?.trim();
    if (!oQueFaz) return null;
    if (state.treino?.do_que === oQueFaz) return state.treino;
    const treino = await escreverTreino(getRequestPool(), ctx.orgId, ctx.orgName, oQueFaz, await idiomaDaEmpresa(ctx.orgId), state.cadastro?.ramo);
    if (treino) await patchOnboardingState(ctx.orgId, { treino });
    return treino;
  } catch (err) {
    if (err instanceof OnboardingError) return null;
    throw err;
  }
}
