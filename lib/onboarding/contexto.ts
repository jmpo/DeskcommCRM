/**
 * O que o wizard precisa saber da empresa para montar os passos — lido uma vez,
 * no servidor, por quem desenha o indicador, por quem roteia e por quem resume.
 */
import { redirect } from "next/navigation";

import { env } from "@/lib/env";
import { moduloLigado } from "@/lib/instalacao/modulos";
import type { ContextoDoPasso } from "@/lib/onboarding/passos";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * As telas que só existem no wizard completo. Quem começa pelo início curto e cai numa
 * delas (link antigo, aba aberta antes) volta para o passo dele, em vez de ver uma etapa
 * que a guia de dentro já cobre.
 */
export async function soNoInicioCompleto(orgId: string): Promise<void> {
  if (await comecaCurto(orgId)) redirect("/onboarding");
}

/**
 * A empresa começa pelo início CURTO (`ContextoDoPasso.curto`)? É quem tem um plano: a
 * chave de IA é da instalação, então o atendente já responde sem configurar nada. Empresa
 * isenta (sem assinatura) e instalação sem cobrança seguem nos passos de sempre, como
 * também quando a leitura falha.
 */
export async function comecaCurto(orgId: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    if (!(await moduloLigado(admin, "cobranca"))) return false;
    const { data } = await admin
      .from("cobranca_assinaturas")
      .select("organization_id")
      .eq("organization_id", orgId)
      .maybeSingle();
    return data !== null;
  } catch {
    return false;
  }
}

/**
 * A conta de quem abriu o link do primeiro acesso: se ela começa pelo início curto, que
 * deixa a senha para o fim, e se a pessoa já andou por ele. Fora do início curto ninguém
 * pediria a senha depois, então ali ela continua sendo a primeira tela.
 */
export async function contaDoPrimeiroAcesso(userId: string): Promise<{ curto: boolean; voltando: boolean }> {
  try {
    const { data } = await createAdminClient()
      .from("user_organizations")
      .select("organization_id, organizations(onboarded_at, onboarding_state)")
      .eq("user_id", userId)
      .is("revoked_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!data) return { curto: false, voltando: false };
    const org = (Array.isArray(data.organizations) ? data.organizations[0] : data.organizations) as
      | { onboarded_at: string | null; onboarding_state: { welcome?: unknown } | null }
      | null
      | undefined;
    return {
      curto: await comecaCurto(data.organization_id as string),
      voltando: Boolean(org?.onboarded_at || org?.onboarding_state?.welcome),
    };
  } catch {
    return { curto: false, voltando: false };
  }
}

export async function contextoDoWizard(orgId: string): Promise<ContextoDoPasso> {
  return { lojaLigada: env.NUVEMSHOP_ENABLED, curto: await comecaCurto(orgId) };
}
