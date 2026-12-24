/**
 * O que o wizard precisa saber da empresa para montar os passos — lido uma vez,
 * no servidor, por quem desenha o indicador, por quem roteia e por quem resume.
 */
import { env } from "@/lib/env";
import { moduloLigado } from "@/lib/instalacao/modulos";
import type { ContextoDoPasso } from "@/lib/onboarding/passos";
import { createAdminClient } from "@/lib/supabase/admin";

/** A empresa está no teste grátis? Falha de leitura → `false`: vale a ordem de sempre. */
export async function empresaEmTeste(orgId: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    if (!(await moduloLigado(admin, "cobranca"))) return false;
    const { data } = await admin
      .from("cobranca_assinaturas")
      .select("estado")
      .eq("organization_id", orgId)
      .maybeSingle();
    return (data as { estado?: string } | null)?.estado === "trial";
  } catch {
    return false;
  }
}

export async function contextoDoWizard(orgId: string): Promise<ContextoDoPasso> {
  return { lojaLigada: env.NUVEMSHOP_ENABLED, verAntesDeConectar: await empresaEmTeste(orgId) };
}
