/**
 * OS MODELOS QUE O DONO DA INSTALAÇÃO PAGA (fork, cobrança do revendedor).
 *
 * O plano é vendido por CLIENTES atendidos e o dono paga a IA. Trocar o modelo do atendente por
 * um seis vezes mais caro não mexe na cota, mexe no bolso de quem vende — e esgota o teto de IA do
 * plano no meio do mês, com as conversas indo para a equipe. Esta lista diz quais modelos podem
 * rodar com a chave da INSTALAÇÃO; com chave própria a empresa usa qualquer um.
 *
 * Vale só na TROCA (publicar, testar, escolher no painel): o que já está no ar segue no ar.
 * Lista vazia, cobrança desligada ou empresa isenta (sem assinatura) = sem limite.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { doBanco } from "@/lib/cobranca/configuracao";
import { idDoModelo } from "@/lib/cobranca/vocabulario";
import { valorDaInstalacao } from "@/lib/instalacao/config";
import { moduloLigado } from "@/lib/instalacao/modulos";

export function lerListaDeModelos(bruto: string | null): string[] {
  return [...new Set((bruto ?? "").split(",").map((m) => m.trim()).filter(Boolean))];
}

export async function modelosLiberados(): Promise<string[]> {
  return lerListaDeModelos(doBanco(await valorDaInstalacao("COBRANCA_MODELOS_DE_IA")));
}

/** Tem chave própria ativa e conferida deste provedor? O motor a prefere à da instalação. */
async function temChavePropria(admin: SupabaseClient, orgId: string, provider: string): Promise<boolean> {
  const { data, error } = await admin
    .from("ai_provider_credentials")
    .select("id")
    .eq("organization_id", orgId)
    .eq("provider", provider)
    .eq("is_active", true)
    .not("validated_at", "is", null)
    .limit(1);
  if (error) throw new Error(`chave própria ilegível: ${error.code ?? "sem_sqlstate"}`);
  return (data ?? []).length > 0;
}

/**
 * Os modelos que esta empresa pode usar deste provedor sem chave própria. `null` = qualquer um.
 * O padrão atual da empresa entra sempre: é com ele que ela nasceu, e barrá-lo travaria o início.
 * Erro de banco LANÇA: é uma troca, e quem chama devolve a falha em vez de deixar passar.
 */
export async function modelosDoPlano(admin: SupabaseClient, orgId: string, provider: string): Promise<ReadonlySet<string> | null> {
  const lista = await modelosLiberados();
  if (lista.length === 0 || !(await moduloLigado(admin, "cobranca"))) return null;
  const { data: assinatura, error } = await admin
    .from("cobranca_assinaturas")
    .select("organization_id")
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw new Error(`assinatura ilegível: ${error.code ?? "sem_sqlstate"}`);
  if (!assinatura || (await temChavePropria(admin, orgId, provider))) return null;
  const { data: org } = await admin.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  const llm = (org?.settings as { llm?: { provider?: string; default_model?: string } } | null)?.llm;
  const padrao = llm?.provider && llm.default_model ? [idDoModelo(llm.provider, llm.default_model)] : [];
  return new Set([...lista, ...padrao]);
}

export interface ModelosDaVersao {
  provider: string;
  model: string;
  credential_id: string | null;
  operator_enabled?: boolean | null;
  operator_model?: string | null;
}

/** Os dois modelos que uma versão gasta: o que conversa e o do operador, quando ligado e diferente. */
function modelosGastos(v: ModelosDaVersao): string[] {
  return [v.model, ...(v.operator_enabled && v.operator_model ? [v.operator_model] : [])].map((m) => idDoModelo(v.provider, m));
}

/** Publicar ou testar esta versão põe a chave da instalação para pagar um modelo fora do plano? */
export async function versaoForaDoPlano(admin: SupabaseClient, orgId: string, agentId: string, versao: ModelosDaVersao): Promise<boolean> {
  if (versao.credential_id !== null) return false;
  const liberados = await modelosDoPlano(admin, orgId, versao.provider);
  if (liberados === null) return false;
  const fora = modelosGastos(versao).filter((m) => !liberados.has(m));
  if (fora.length === 0) return false;
  // Quem já atende com o modelo continua podendo mudar as instruções.
  const { data: agente } = await admin
    .from("ai_agents").select("published_version_id").eq("organization_id", orgId).eq("id", agentId).maybeSingle();
  if (!agente?.published_version_id) return true;
  const { data: noAr } = await admin
    .from("ai_agent_versions")
    .select("provider,model,credential_id,operator_enabled,operator_model")
    .eq("organization_id", orgId)
    .eq("id", agente.published_version_id)
    .maybeSingle();
  const atuais = noAr && noAr.credential_id === null ? modelosGastos(noAr as ModelosDaVersao) : [];
  return fora.some((m) => !atuais.includes(m));
}
