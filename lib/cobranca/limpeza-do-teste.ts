/**
 * APAGAR AS CONTAS DE TESTE QUE NINGUÉM QUIS (fork) — roda no cron horário da cobrança, por
 * último. Nasce desligada (`TESTE_GRATIS_EXCLUSAO`): até alguém ligar, a tela só MOSTRA a lista.
 *
 * Só entra quem abriu a conta sozinho pelo site, terminou o teste, está suspenso por isso e nunca
 * pagou nem começou a pagar. Quem decide é o banco (`fn_teste_abandonado`, migration 9998),
 * dentro da transação que apaga: o filtro daqui só escolhe quem perguntar.
 *
 * O negócio no funil de quem vende NÃO se apaga: fica como perdido, com o passo em que parou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

import { logger } from "@/lib/logger";
import { ExclusaoInterrompida, excluirOrganizacao } from "@/lib/tenants/exclusao";

import { recuperacaoDoTeste } from "./configuracao";
import { conversaDasContas } from "./funil-do-teste";
import { cabeAvisar, cabeExcluir, DIAS_DE_AVISO, prazoDeExclusao, type PrazoDeExclusao } from "./prazo-de-exclusao";
import { avisarQueVaiApagar, lerSituacaoDoTeste, type SituacaoDoTeste } from "./recuperacao-do-teste";

// ponytail: teto da lista e da rodada; com mais contas paradas que isto, a próxima hora pega o resto.
const CONTAS_POR_RODADA = 100;
/** Um erro de regra não leva a instalação inteira numa hora só. */
const EXCLUSOES_POR_RODADA = 10;
const MOTIVO = "Teste grátis terminado há mais de 30 dias, sem nenhum pagamento";

export interface ContaAbandonada {
  readonly id: string;
  readonly nome: string;
  readonly slug: string;
  readonly situacao: SituacaoDoTeste;
  readonly prazo: PrazoDeExclusao;
  readonly silencio: boolean;
}

/** As contas de teste paradas, a que sai primeiro no topo. LANÇA se não der para ler a conversa com cada uma. */
export async function contasAbandonadas(admin: SupabaseClient, funilId: string | null, agora: Date): Promise<ContaAbandonada[]> {
  const { data, error } = await admin
    .from("organizations")
    .select("id, slug, display_name, cobranca_assinaturas!inner(organization_id)")
    // Só o tipo: quem está de fato suspensa é `prazoDeExclusao` que diz, pela régua única.
    .eq("suspended_kind", "cobranca")
    .not("settings->provisioning", "is", null)
    .is("cobranca_assinaturas.provedor", null)
    .is("cobranca_assinaturas.periodo_pago_desde", null)
    .is("cobranca_assinaturas.proximo_vencimento", null)
    .eq("cobranca_assinaturas.assinaturas_vivas", 0)
    .order("suspended_at")
    .limit(CONTAS_POR_RODADA);
  if (error) throw new Error(`contas de teste paradas ilegíveis (${error.code ?? "sem_codigo"})`);
  const linhas = (data ?? []) as unknown as { id: string; slug: string; display_name: string }[];
  if (linhas.length === 0) return [];
  const conversa = funilId === null ? null : await conversaDasContas(admin, funilId, agora);
  const lidas = await Promise.all(
    linhas.map(async (o): Promise<ContaAbandonada[]> => {
      const situacao = await lerSituacaoDoTeste(admin, o.id);
      const silencio = conversa?.caladas.has(o.id) ?? false;
      const prazo = situacao && prazoDeExclusao(situacao, agora, { semAviso: silencio, escreveuEm: conversa?.escreveuEm.get(o.id) });
      return prazo ? [{ id: o.id, nome: o.display_name, slug: o.slug, situacao, prazo, silencio }] : [];
    }),
  );
  return lidas.flat().sort((a, b) => a.prazo.excluiEm.getTime() - b.prazo.excluiEm.getTime());
}

async function excluir(admin: SupabaseClient, c: ContaAbandonada): Promise<void> {
  const entrada = { orgId: c.id, atorId: null, confirmacao: c.slug, motivo: MOTIVO, requestId: randomUUID() };
  try {
    await excluirOrganizacao(admin, entrada);
  } catch (e) {
    // Depois do commit a conta já não aparece na lista: a retomada é agora ou nunca.
    if (!(e instanceof ExclusaoInterrompida)) throw e;
    await excluirOrganizacao(admin, entrada);
  }
}

export async function limparTestesAbandonados(admin: SupabaseClient, agora = new Date()): Promise<{ avisados: number; excluidos: number; falhas: number }> {
  const resumo = { avisados: 0, excluidos: 0, falhas: 0 };
  const { exclusao, funilId } = await recuperacaoDoTeste();
  if (!exclusao) return resumo;
  let contas: ContaAbandonada[];
  try {
    contas = await contasAbandonadas(admin, funilId, agora);
  } catch (e) {
    logger.error("cobranca.limpeza_do_teste_falhou", { organization_id: null, erro: e instanceof Error ? e.message : "desconhecido" });
    return { ...resumo, falhas: 1 };
  }
  for (const c of contas) {
    try {
      if (cabeExcluir(c.prazo, agora, c.silencio)) {
        if (resumo.excluidos >= EXCLUSOES_POR_RODADA) continue;
        await excluir(admin, c);
        resumo.excluidos += 1;
      } else if (!c.silencio && cabeAvisar(c.prazo, agora)) {
        // A data do e-mail é a mesma que `prazoDeExclusao` vai calcular a partir deste aviso.
        const data = new Date(Math.max(c.prazo.excluiEm.getTime(), agora.getTime() + DIAS_DE_AVISO * 24 * 3_600_000));
        if (await avisarQueVaiApagar(admin, c.situacao, c.prazo.desde, data, agora)) resumo.avisados += 1;
      }
    } catch (e) {
      resumo.falhas += 1;
      logger.error("cobranca.limpeza_do_teste_falhou", { organization_id: c.id, erro: e instanceof Error ? e.message : "desconhecido" });
    }
  }
  return resumo;
}
