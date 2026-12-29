/**
 * A RODADA HORÁRIA DA COBRANÇA (spec da cobrança do revendedor §8).
 *
 * Três passos, nesta ordem:
 *  1. reconciliação — relê pela API quem `fn_cobranca_reconciliaveis` marca
 *     `precisa_reler`: 50 por rodada, a nunca lida primeiro. Cura o webhook
 *     perdido, o provedor que desistiu de avisar e a VPS que ficou fora do ar;
 *  2. régua só com o banco para as demais. Quem teve a leitura FALHANDO nesta
 *     rodada não passa pela régua: com o provedor fora, suspender seria decidir
 *     sobre uma linha velha;
 *  3. aviso de 80% do teto de IA do plano, um por empresa por mês (a função
 *     do banco deduplica); de 100% em diante quem fala é o bloqueio do motor.
 *  4. fork (9996): avisos da cota de clientes do plano (80, 100 e 110%) e a volta
 *     à IA das conversas que ela parou (`cota.ts`).
 *  5. fork: ajuda a quem parou no meio do teste grátis (`recuperacao-do-teste.ts`);
 *  6. fork: apaga a conta de teste abandonada (`limpeza-do-teste.ts`), por último.
 * Cada empresa é isolada: a falha de uma vira contagem e log, e a rodada segue.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AcaoDaRegua } from "@/lib/cobranca/regua";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma, type Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import { ehOperante } from "@/lib/organizacao/operante";

import { avisarCotas, devolverParadasPelaCota } from "./cota";
import { enviarAvisoAosAdmins } from "./emails";
import { contasCaladas } from "./funil-do-teste";
import { limparTestesAbandonados } from "./limpeza-do-teste";
import { noTesteSemAssinatura, tetoDeIaEmVigor } from "./planos";
import { recuperarTestes } from "./recuperacao-do-teste";
import { aplicarRegua, sincronizar, type DependenciasDaCobranca } from "./sincronizar";

export interface ResumoDaRodada {
  relidas: number;
  falhas: number;
  avisos: number;
  suspensas: number;
  reativadas: number;
  canceladas: number;
  avisosDeIa: number;
  avisosDeCota: number;
  devolvidasDaCota: number;
  ajudasDoTeste: number;
  etapasDoTeste: number;
  testesProrrogados: number;
  testesAvisados: number;
  testesExcluidos: number;
}

export const LIMITE_DA_RECONCILIACAO = 50;
const LIMIAR_DO_AVISO_DE_IA = 0.8;
// Teto de linhas por resposta do PostgREST (max_rows) numa instalação padrão.
const PAGE_SIZE = 1000;
const LOTE_DE_EMPRESAS = 200;

interface Reconciliavel {
  organization_id: string;
  relida_em: string | null;
  precisa_reler: boolean;
}

const instante = (v: string | null) => (v === null ? Number.MIN_SAFE_INTEGER : Date.parse(v));

export async function rodadaDaCobranca(admin: SupabaseClient, recebidas: DependenciasDaCobranca = {}): Promise<ResumoDaRodada> {
  // Fork: quem pediu para não receber mais nada não recebe o e-mail; o aviso segue na conta dela.
  const caladas = await contasCaladas(admin);
  const enviar = recebidas.enviarAviso ?? enviarAvisoAosAdmins;
  const deps: DependenciasDaCobranca =
    caladas.size === 0 ? recebidas : { ...recebidas, enviarAviso: async (a, org, ...resto) => (caladas.has(org.id) ? undefined : enviar(a, org, ...resto)) };
  const resumo: ResumoDaRodada = { relidas: 0, falhas: 0, avisos: 0, suspensas: 0, reativadas: 0, canceladas: 0, avisosDeIa: 0, avisosDeCota: 0, devolvidasDaCota: 0, ajudasDoTeste: 0, etapasDoTeste: 0, testesProrrogados: 0, testesAvisados: 0, testesExcluidos: 0 };
  const contar = (acao: AcaoDaRegua["tipo"]) => {
    if (acao === "avisar") resumo.avisos += 1;
    else if (acao === "suspender") resumo.suspensas += 1;
    else if (acao === "reativar") resumo.reativadas += 1;
    else if (acao === "cancelar_no_provedor") resumo.canceladas += 1;
  };
  const falhou = (org: string, e: unknown) => {
    resumo.falhas += 1;
    logger.error("cobranca.rodada_falhou", { organization_id: org, erro: e instanceof Error ? e.message : "desconhecido" });
  };

  // O PostgREST pode cortar a resposta antes de ela chegar aqui (max_rows).
  // A prioridade e o recorte precisam valer no banco, inclusive para a
  // assinatura nunca lida que ficou depois das primeiras 1.000 linhas.
  const { data: conjunto, error } = await admin
    .rpc("fn_cobranca_reconciliaveis")
    .eq("precisa_reler", true)
    .order("relida_em", { ascending: true, nullsFirst: true })
    .limit(LIMITE_DA_RECONCILIACAO);
  if (error) throw new Error(`cobranca: reconciliáveis ilegíveis (${error.code ?? "sem_codigo"})`);
  const fila = ((conjunto ?? []) as Reconciliavel[])
    .filter((l) => l.precisa_reler)
    .sort((a, b) => instante(a.relida_em) - instante(b.relida_em))
    .slice(0, LIMITE_DA_RECONCILIACAO);

  const jaVistas = new Set<string>();
  for (const { organization_id: org } of fila) {
    jaVistas.add(org);
    try {
      const r = await sincronizar(admin, org, deps);
      if (r.tipo === "falhou") resumo.falhas += 1;
      // sem provedor a régua já rodou dentro de sincronizar: a ação aconteceu e tem de entrar no resumo
      if (r.tipo === "sem_provedor") contar(r.acao);
      if (r.tipo === "aplicada") {
        resumo.relidas += 1;
        contar(r.acao);
      }
    } catch (e) {
      falhou(org, e);
    }
  }

  const todas: Array<{ organization_id: string }> = [];
  let inicio = 0;
  for (let pagina = 0; pagina < 100; pagina++) {
    const { data: lote, error: erroDoLote } = await admin
      .from("cobranca_assinaturas")
      .select("organization_id")
      .not("organization_id", "is", null)
      // range sem ordem total não é paginação: o Postgres não garante a mesma ordem entre duas leituras
      .order("organization_id", { ascending: true })
      .range(inicio, inicio + PAGE_SIZE - 1);
    if (erroDoLote) throw new Error(`cobranca: assinaturas ilegíveis (${erroDoLote.code ?? "sem_codigo"})`);
    const linhasDoLote = (lote ?? []) as Array<{ organization_id: string }>;
    if (linhasDoLote.length === 0) break;
    todas.push(...linhasDoLote);
    inicio += linhasDoLote.length;
    if (linhasDoLote.length < PAGE_SIZE) break;
  }
  for (const { organization_id: org } of todas) {
    if (jaVistas.has(org)) continue;
    try {
      contar(await aplicarRegua(admin, org, deps));
    } catch (e) {
      falhou(org, e);
    }
  }

  resumo.avisosDeIa = await avisarTetoDeIa(admin);
  resumo.avisosDeCota = await avisarCotas(admin);
  resumo.devolvidasDaCota = await devolverParadasPelaCota(admin);
  // Depois da régua: quem acabou de ser suspenso ou reativado já aparece na etapa certa.
  const testes = await recuperarTestes(admin);
  resumo.ajudasDoTeste = testes.ajudas;
  resumo.etapasDoTeste = testes.etapas;
  resumo.testesProrrogados = testes.prorrogados;
  resumo.falhas += testes.falhas;
  const limpeza = await limparTestesAbandonados(admin);
  resumo.testesAvisados = limpeza.avisados;
  resumo.testesExcluidos = limpeza.excluidos;
  resumo.falhas += limpeza.falhas;
  return resumo;
}

async function avisarTetoDeIa(admin: SupabaseClient): Promise<number> {
  const { data: planos, error } = await admin
    .from("cobranca_planos")
    .select("id, teto_ia_usd_cents, teto_ia_teste_usd_cents");
  if (error) throw new Error(`cobranca: planos ilegíveis (${error.code ?? "sem_codigo"})`);
  type PlanoComTeto = { id: string; teto_ia_usd_cents: number | null; teto_ia_teste_usd_cents?: number | null };
  // Fork (9997): o plano sem teto próprio ainda pode ter um para o teste grátis.
  const planoPorId = new Map(
    ((planos ?? []) as PlanoComTeto[])
      .filter((p) => p.teto_ia_usd_cents !== null || (p.teto_ia_teste_usd_cents ?? null) !== null)
      .map((p) => [p.id, p]),
  );
  if (planoPorId.size === 0) return 0;

  type AssinaturaComTeto = { organization_id: string; plano_id: string; estado: string; assinaturas_vivas: number };
  const comTeto: AssinaturaComTeto[] = [];
  let inicioTeto = 0;
  for (let pagina = 0; pagina < 100; pagina++) {
    const { data: lote, error: erroDoLote } = await admin
      .from("cobranca_assinaturas")
      .select("organization_id, plano_id, estado, assinaturas_vivas")
      .in("plano_id", [...planoPorId.keys()])
      .order("organization_id", { ascending: true })
      .range(inicioTeto, inicioTeto + PAGE_SIZE - 1);
    if (erroDoLote) throw new Error(`cobranca: assinaturas com teto ilegíveis (${erroDoLote.code ?? "sem_codigo"})`);
    const linhasDoLote = (lote ?? []) as AssinaturaComTeto[];
    if (linhasDoLote.length === 0) break;
    comTeto.push(...linhasDoLote);
    inicioTeto += linhasDoLote.length;
    if (linhasDoLote.length < PAGE_SIZE) break;
  }
  if (comTeto.length === 0) return 0;

  // Em lotes: um .in() único com todas as empresas também seria cortado em
  // max_rows, e mil UUIDs na query string passam do limite de URL do proxy.
  const ids = comTeto.map((l) => l.organization_id);
  const orgs: Array<{ id: string; status: string; locale: string | null }> = [];
  for (let i = 0; i < ids.length; i += LOTE_DE_EMPRESAS) {
    const { data: lote, error: erroDasOrgs } = await admin
      .from("organizations")
      .select("id, status, locale")
      .in("id", ids.slice(i, i + LOTE_DE_EMPRESAS));
    if (erroDasOrgs) throw new Error(`cobranca: empresas ilegíveis (${erroDasOrgs.code ?? "sem_codigo"})`);
    orgs.push(...((lote ?? []) as typeof orgs));
  }
  const idiomaDe = new Map<string, Idioma>(
    orgs
      .filter((o) => ehOperante(o.status))
      .map((o) => [o.id, normalizarIdioma(o.locale)]),
  );

  let avisos = 0;
  for (const assinatura of comTeto) {
    const org = assinatura.organization_id;
    const idioma = idiomaDe.get(org);
    const plano = planoPorId.get(assinatura.plano_id);
    const teto = plano ? tetoDeIaEmVigor(plano, assinatura) : null;
    if (idioma === undefined || teto === null) continue;
    const { data: gastoLido, error: erroDoGasto } = await admin.rpc("fn_gasto_de_ia_do_mes", { p_org: org });
    if (erroDoGasto) {
      logger.warn("cobranca.gasto_de_ia_ilegivel", { organization_id: org, codigo: erroDoGasto.code ?? null });
      continue;
    }
    const gasto = Number(gastoLido ?? 0);
    if (gasto < teto * LIMIAR_DO_AVISO_DE_IA || gasto >= teto) continue;
    const t = (s: string) => traduzir(s, idioma);
    // Fork (9991): o aviso fala em porcentagem, como o painel. O teto é CUSTO de
    // IA, sem margem — mostrar «US$ x de US$ y» à empresa expunha o custo, e não
    // a unidade que ela comprou.
    const { data: ganhou, error: erroDoAviso } = await admin.rpc("fn_cobranca_avisar_teto_de_ia", {
      p_org: org,
      p_titulo: t("O uso de IA do plano chegou a 80%"),
      p_corpo: t(
        noTesteSemAssinatura(assinatura)
          ? "A empresa já usou {pct}% da IA incluída no teste grátis. Ao chegar a 100%, as conversas passam para a equipe. Para continuar com a IA, assine em Plano e cobrança."
          : "Neste mês a empresa já usou {pct}% da IA incluída no plano. Ao chegar a 100%, as conversas passam para a equipe. Para aumentar, troque de plano em Plano e cobrança.",
      ).replace("{pct}", String(Math.floor((gasto / teto) * 100))),
    });
    if (erroDoAviso) {
      logger.warn("cobranca.aviso_de_ia_nao_registrado", { organization_id: org, codigo: erroDoAviso.code ?? null });
      continue;
    }
    if (ganhou === true) avisos += 1;
  }
  return avisos;
}
