"use server";

import { revalidatePath } from "next/cache";

import { registrarNumeroConectado } from "./_numero";
import { OnboardingError, requireOnboardingCtx } from "./_shared";

/** O número conectado pela guia, já dentro do sistema. A tela é quem volta para a guia. */
export async function registrarNumeroDaGuia(sessionName: string): Promise<{ ok: boolean }> {
  try {
    const ctx = await requireOnboardingCtx();
    await registrarNumeroConectado(ctx, sessionName, "WORKING");
  } catch (err) {
    if (err instanceof OnboardingError) return { ok: false };
    throw err;
  }
  revalidatePath("/app", "layout");
  return { ok: true };
}
