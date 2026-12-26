/**
 * O FUNIL DE QUEM VENDE anda com o teste do cliente (fork).
 *
 * O negócio nasce no funil da empresa do dono da instalação quando a pessoa preenche
 * o formulário do site, com `cuenta_id` (ou `conta_id`) nos campos: é a empresa que o
 * formulário criou. Aqui cada negócio vai para a etapa que os FATOS dessa empresa dizem.
 *
 * ⚠️ QUAL funil é escolhido por quem administra a INSTALAÇÃO (`TESTE_GRATIS_FUNIL`), e
 * não pela presença do campo: se bastasse o campo, qualquer empresa hospedada criaria um
 * negócio com o id de outra e veria por onde ela anda.
 *
 * As etapas são achadas pelo slug, como nas pontes da agenda e do handoff: funil sem a
 * etapa correspondente só pula aquele passo. Ganho e perda saem das marcas do funil.
 *
 * Funil que declara o campo `passo_que_falta` (ou `paso_que_falta`) recebe nele o passo
 * em que a pessoa parou, no idioma da empresa que vende: é o que o cartão mostra e o que
 * uma mensagem automática pode dizer. Sem o campo declarado, nada é gravado.
 *
 * Só anda PARA A FRENTE. Quem o atendente pôs adiante fica onde está, e quem perdeu o
 * número conectado não volta: a etapa conta até onde a pessoa chegou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

import { moveLeadHandler, updateLeadHandler } from "@/app/api/v1/leads/_handler";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import { ehOperante } from "@/lib/organizacao/operante";

import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const DIAS_DO_FIM_MS = 3 * 24 * 3_600_000;
// ponytail: teto por rodada; acima disto, paginar por `created_at`.
const NEGOCIOS_POR_RODADA = 500;
const CAMPOS_DO_PASSO = ["passo_que_falta", "paso_que_falta"];
/** O funil guarda negócio de meses atrás: depois disto o teste já se decidiu. */
const IDADE_MAXIMA_MS = 60 * 24 * 3_600_000;

export type PassoDoFunil = "entrou" | "conectou" | "atendendo" | "acabando" | "cliente" | "nao_seguiu";

const SLUGS: Record<Exclude<PassoDoFunil, "cliente" | "nao_seguiu">, readonly string[]> = {
  entrou: ["entrou", "entro"],
  conectou: ["whatsapp_conectado"],
  atendendo: ["atendendo", "atendiendo"],
  acabando: ["por_vencer", "acabando"],
};

export interface EtapaDoFunil {
  id: string;
  slug: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
}

/** `null` = a pessoa ainda não fez nada: o negócio fica onde nasceu. */
export function passoDoTeste(s: SituacaoDoTeste, agora: Date): PassoDoFunil | null {
  if (s.estado === "ativa") return "cliente";
  if (!ehOperante(s.status) || s.estado === "cancelada") return "nao_seguiu";
  // Venceu sem pagar: a régua ainda dá dois dias antes de suspender, e o negócio segue vivo até lá.
  if (s.estado !== "trial" || (s.trialAte !== null && s.trialAte.getTime() - agora.getTime() <= DIAS_DO_FIM_MS)) return "acabando";
  if (s.atendendo) return "atendendo";
  if (s.conectou) return "conectou";
  return s.entrou ? "entrou" : null;
}

/** A etapa a que o passo leva, ou `null` se o negócio já está nela ou adiante. */
export function etapaDoPasso(passo: PassoDoFunil, atualId: string, etapas: readonly EtapaDoFunil[]): EtapaDoFunil | null {
  const alvo = etapas.find((e) => {
    if (passo === "cliente") return e.is_won;
    if (passo === "nao_seguiu") return e.is_lost;
    return !e.is_won && !e.is_lost && SLUGS[passo].includes(e.slug.replace(/-/g, "_"));
  });
  const atual = etapas.find((e) => e.id === atualId);
  if (!alvo || !atual || alvo.id === atual.id) return null;
  // Pagou depois de o negócio ter sido dado como perdido: é cliente. O resto só anda para a frente.
  if (atual.is_won || (atual.is_lost && passo !== "cliente")) return null;
  return alvo.is_won || alvo.is_lost || alvo.position > atual.position ? alvo : null;
}

type Negocio = { id: string; stage_id: string; custom_fields: Record<string, unknown> | null };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function acompanharNoFunil(
  admin: SupabaseClient,
  funilId: string,
  ler: (orgId: string) => Promise<SituacaoDoTeste | null>,
  agora: Date,
): Promise<{ movidos: number; falhas: number }> {
  const resumo = { movidos: 0, falhas: 0 };
  const { data: funil, error: erroDoFunil } = await admin.from("crm_pipelines").select("organization_id, settings, organizations(locale)").eq("id", funilId).maybeSingle();
  if (erroDoFunil) throw new Error(`funil do teste ilegível (${erroDoFunil.code ?? "sem_codigo"})`);
  if (!funil) return resumo; // apagado depois de escolhido: a tela mostra "Nenhum"
  const { organization_id: organizationId, settings, organizations: empresa } = funil as unknown as {
    organization_id: string;
    settings: { fields?: { key?: string }[] } | null;
    organizations: { locale: string | null } | null;
  };
  const campo = settings?.fields?.find((f) => CAMPOS_DO_PASSO.includes(f.key ?? ""))?.key;
  const idioma = normalizarIdioma(empresa?.locale);

  const [etapas, negocios] = await Promise.all([
    admin.from("crm_stages").select("id, slug, position, is_won, is_lost").eq("organization_id", organizationId).eq("pipeline_id", funilId).eq("is_archived", false),
    admin
      .from("crm_leads")
      .select("id, stage_id, custom_fields")
      .eq("organization_id", organizationId)
      .eq("pipeline_id", funilId)
      .in("status", ["open", "lost"])
      .gte("created_at", new Date(agora.getTime() - IDADE_MAXIMA_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(NEGOCIOS_POR_RODADA),
  ]);
  const erro = etapas.error ?? negocios.error;
  if (erro) throw new Error(`negócios do teste ilegíveis (${erro.code ?? "sem_codigo"})`);

  for (const n of (negocios.data ?? []) as Negocio[]) {
    const conta = n.custom_fields?.cuenta_id ?? n.custom_fields?.conta_id;
    if (typeof conta !== "string" || !UUID.test(conta)) continue;
    try {
      const s = await ler(conta);
      const ctx = { organization_id: organizationId, actor: { type: "webhook_source" as const, id: "teste-gratis" }, requestId: randomUUID() };
      const falta = s && traduzir(s.falta ?? "Já atende clientes", idioma);
      if (campo && falta && n.custom_fields?.[campo] !== falta) await updateLeadHandler(admin as never, ctx, n.id, { custom_fields: { [campo]: falta } });
      const passo = s && passoDoTeste(s, agora);
      const alvo = passo && etapaDoPasso(passo, n.stage_id, (etapas.data ?? []) as EtapaDoFunil[]);
      if (!alvo) continue;
      await moveLeadHandler(
        admin as never,
        ctx,
        n.id,
        { to_stage_id: alvo.id, ...(alvo.is_lost ? { lost_reason: "no_response" } : {}) },
      );
      resumo.movidos += 1;
    } catch (e) {
      resumo.falhas += 1;
      logger.warn("cobranca.funil_do_teste_falhou", { organization_id: organizationId, lead_id: n.id, erro: e instanceof Error ? e.message : "desconhecido" });
    }
  }
  return resumo;
}
