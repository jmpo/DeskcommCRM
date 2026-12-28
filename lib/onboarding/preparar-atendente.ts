/**
 * O ATENDENTE DO INÍCIO CURTO — nasce do que a pessoa contou no primeiro passo, sem
 * nenhuma tela de configuração no meio.
 *
 * É a mesma receita do passo "Treinar" (`app/actions/onboarding/createDefaultAgent.ts`):
 * o texto que a IA escreve a partir de uma linha (`treino.ts`), o agente PADRÃO da empresa
 * e a primeira versão, em rascunho enquanto não há número. O que muda é quem pede: a tela
 * "Veja ele atender", sozinha, assim que abre.
 *
 * Chamar de novo é inofensivo: com o agente pronto para o texto atual, devolve o que existe.
 */
import type pg from "pg";

import { idiomaDaEmpresa, loadOnboardingState, patchOnboardingState } from "@/app/actions/onboarding/_shared";
import { publishFirstVersion } from "@/lib/ai/agents/first-publication";
import { ondeTrabalha, promptDoOnboarding } from "@/lib/ai/agents/prompt-do-onboarding";
import { audit } from "@/lib/audit";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import type { createAdminClient } from "@/lib/supabase/admin";

import { comTreino, escreverTreino } from "./treino";

type Admin = ReturnType<typeof createAdminClient>;

export type AtendentePreparado =
  | { ok: true; agenteId: string; versaoId: string }
  /** `motivo` é o código de `publishFirstVersion` ou do banco: vai para o log, nunca para a tela. */
  | { ok: false; motivo: string };

const JEITO = "ecommerce_friendly";

export async function prepararAtendente(
  admin: Admin,
  pool: pg.Pool,
  o: { orgId: string; orgName: string; userId: string; requestId: string },
): Promise<AtendentePreparado> {
  const { orgId, orgName, userId, requestId } = o;
  const falhou = (motivo: string): AtendentePreparado => {
    logger.warn("onboarding.atendente_nao_preparado", { organization_id: orgId, motivo });
    return { ok: false, motivo };
  };

  const { state } = await loadOnboardingState(orgId);
  const oQueFaz = state.welcome?.o_que_faz?.trim() ?? "";
  const idioma = await idiomaDaEmpresa(orgId);

  const { data: atual, error } = await admin
    .from("ai_agents")
    .select("id, system_prompt, published_version_id, archived_at")
    .eq("organization_id", orgId)
    .eq("is_default", true)
    .maybeSingle();
  if (error) return falhou(error.message);
  // Já no ar: o texto passa a ser de quem o edita, e este passo não mexe nele.
  if (atual?.published_version_id) return { ok: true, agenteId: atual.id, versaoId: atual.published_version_id };

  const doTextoAtual = Boolean(atual?.system_prompt?.includes(ondeTrabalha(orgName, oQueFaz || undefined, idioma)));
  const rascunho = atual ? await ultimaVersao(admin, orgId, atual.id) : null;
  if (atual && rascunho && doTextoAtual) return { ok: true, agenteId: atual.id, versaoId: rascunho.id };

  let treino = state.treino?.do_que === oQueFaz ? state.treino : null;
  if (!treino && oQueFaz) treino = await escreverTreino(pool, orgId, orgName, oQueFaz, idioma, state.cadastro?.ramo);
  const systemPrompt = comTreino(promptDoOnboarding(JEITO, orgName, oQueFaz || undefined, idioma), treino?.instrucoes, idioma);

  let agente = atual ? { id: atual.id as string, published_version_id: null } : null;
  if (agente) {
    const { error: erroDoTexto } = await admin
      .from("ai_agents")
      .update({ system_prompt: systemPrompt, is_active: true })
      .eq("organization_id", orgId)
      .eq("id", agente.id);
    if (erroDoTexto) return falhou(erroDoTexto.message);
    if (rascunho && !(await descartarRascunho(admin, orgId, agente.id, rascunho))) return { ok: true, agenteId: agente.id, versaoId: rascunho.id };
  } else {
    const { data: novo, error: erroDoAgente } = await admin
      .from("ai_agents")
      .insert({
        organization_id: orgId,
        name: traduzir("Atendente IA", idioma),
        system_prompt: systemPrompt,
        kind: "mcp_agent",
        is_default: true,
        is_active: true,
        created_by: userId,
      })
      .select("id")
      .single();
    if (erroDoAgente || !novo) {
      // Duas abas ao mesmo tempo: o índice de um padrão por empresa deixa passar uma só, e a outra usa o dela.
      if (erroDoAgente?.code === "23505") return prepararAtendente(admin, pool, o);
      return falhou(erroDoAgente?.message ?? "agente_nao_criado");
    }
    agente = { id: novo.id as string, published_version_id: null };
  }

  const publicacao = await publishFirstVersion(admin, orgId, agente, systemPrompt, userId);
  const versao = await ultimaVersao(admin, orgId, agente.id);

  await patchOnboardingState(orgId, {
    ai: { agent_id: agente.id, prompt_template: JEITO },
    ...(treino ? { treino } : {}),
  });
  await audit({
    action: "onboarding.ai_configured",
    actorUserId: userId,
    organizationId: orgId,
    resourceType: "ai_agent",
    resourceId: agente.id,
    requestId,
    metadata: { prompt_template: JEITO, published: publicacao.published, ...(publicacao.published ? {} : { publish_blocked_by: publicacao.reason }) },
  });
  if (!atual) {
    const { error: erroDoEvento } = await admin.from("event_log").insert({
      organization_id: orgId,
      event_type: "ai_agent.created",
      entity_kind: "ai_agent",
      payload: { agent_id: agente.id, source: "onboarding", published: publicacao.published },
    });
    if (erroDoEvento) logger.warn("onboarding.evento_nao_gravado", { organization_id: orgId, error: erroDoEvento.message });
  }

  if (!versao) return falhou(publicacao.published ? "sem_versao" : publicacao.reason);
  return { ok: true, agenteId: agente.id, versaoId: versao.id };
}

interface Versao {
  id: string;
  status: string;
  provisioning_origin: string | null;
  version_number: number;
}

async function ultimaVersao(admin: Admin, orgId: string, agenteId: string): Promise<Versao | null> {
  const { data } = await admin
    .from("ai_agent_versions")
    .select("id, status, provisioning_origin, version_number")
    .eq("organization_id", orgId)
    .eq("agent_id", agenteId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as Versao | null;
}

/**
 * A pessoa voltou e contou melhor o que vende: o rascunho do texto antigo sai e nasce outro.
 *
 * Trocar o texto DENTRO dele não serve: o gatilho `trg_agent_provisioning_origin` apaga a
 * procedência de qualquer versão editada, e sem ela o agente não entra no ar sozinho quando
 * o número chega (`ativarAgenteDoOnboarding`). Só sai o rascunho que este início criou e que
 * ninguém publicou; versão de outra origem fica, e é ela que a tela usa (`false`).
 */
async function descartarRascunho(admin: Admin, orgId: string, agenteId: string, v: Versao): Promise<boolean> {
  if (v.status !== "draft" || v.provisioning_origin !== "onboarding" || v.version_number !== 1) return false;
  // Os ensaios apontam para a versão com `on delete restrict`: vão antes. Só os ensaios.
  const { error: dosEnsaios } = await admin
    .from("ai_agent_runs")
    .delete()
    .eq("organization_id", orgId)
    .eq("agent_version_id", v.id)
    .eq("is_dry_run", true);
  if (dosEnsaios) return false;
  const { data, error } = await admin
    .from("ai_agent_versions")
    .delete()
    .eq("organization_id", orgId)
    .eq("agent_id", agenteId)
    .eq("id", v.id)
    .eq("status", "draft")
    .eq("provisioning_origin", "onboarding")
    .select("id");
  return !error && data?.length === 1;
}
