"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { registrarNumeroConectado } from "./_numero";
import { requireOnboardingCtx, patchOnboardingState } from "./_shared";

export async function skipWhatsapp(): Promise<void> {
  const ctx = await requireOnboardingCtx();
  await patchOnboardingState(ctx.orgId, {
    whatsapp: { status: "skipped", skipped: true },
  });
  await audit({
    action: "onboarding.whatsapp_skipped",
    actorUserId: ctx.userId,
    organizationId: ctx.orgId,
  });
  // O roteador do wizard decide o próximo step (Nuvemshop só existe com
  // NUVEMSHOP_ENABLED) — hardcodar aqui mandava o usuário pra um step oculto.
  // A invalidação vem antes: o `/onboarding` guardado no cache do navegador
  // ainda apontaria para ESTE passo (ver `createDefaultAgent`).
  revalidatePath("/onboarding", "layout");
  redirect("/onboarding");
}

export async function markWhatsappConfigured(
  sessionName: string,
  status: string,
): Promise<void> {
  const ctx = await requireOnboardingCtx();
  await registrarNumeroConectado(ctx, sessionName, status);
  revalidatePath("/onboarding", "layout");
  redirect("/onboarding");
}

export async function skipNuvemshop(): Promise<void> {
  const ctx = await requireOnboardingCtx();
  await patchOnboardingState(ctx.orgId, {
    nuvemshop: { skipped: true },
  });
  await audit({
    action: "onboarding.nuvemshop_skipped",
    actorUserId: ctx.userId,
    organizationId: ctx.orgId,
  });
  redirect("/onboarding");
}

export async function markNuvemshopConfigured(): Promise<void> {
  const ctx = await requireOnboardingCtx();
  await patchOnboardingState(ctx.orgId, {
    nuvemshop: { connected_at: new Date().toISOString() },
  });
  redirect("/onboarding");
}
