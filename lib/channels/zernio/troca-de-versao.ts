/**
 * A TROCA DE VERSÃO do webhook do provedor: o candidato (criado ao lado e
 * comparado em sombra — `./webhook-candidato.ts`) passa a ser o principal, e o
 * principal de antes fica DESLIGADO no provedor, guardado como candidato. Nada é
 * apagado: voltar atrás é pedir a troca para a outra versão.
 *
 * ─── Por que pela versão-alvo, e não "trocar os dois de lugar" ──────────────
 *
 * A troca escreve em mais de um lugar (dois segredos, dois ids, o estado de dois
 * webhooks no provedor). Uma troca que cai no meio e é chamada de novo não pode
 * DESFAZER o que já fez — e um "inverta os papéis" faria exatamente isso. Pedida
 * pela versão-alvo, a mesma chamada converge: o que já está na versão pedida fica,
 * e o que faltou se completa.
 *
 * ─── A ordem das escritas ───────────────────────────────────────────────────
 *
 *   1. o webhook-alvo é LIGADO antes de virar principal (na volta à v1, ele
 *      estava desligado);
 *   2. os segredos trocam de lugar — a partir daqui a entrega da versão-alvo
 *      entra na conversa e a da outra só é arquivada (`conferirEntregaDoCanal`,
 *      em `../inbound.ts`). A mesma mensagem pelas duas versões não entra duas
 *      vezes: a ingestão é idempotente pelo id da mensagem;
 *   3. os ids acompanham os segredos;
 *   4. o webhook da outra versão é DESLIGADO (falhar aqui não desfaz nada: ele
 *      só segue arquivando).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { gravarPelaTela } from "@/lib/instalacao/config";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import type { CredencialDaV2 } from "./api-v2";
import { editarWebhookV2, listarWebhooksV2, type WebhookV2 } from "./webhook-candidato";
import {
  CHAVE_DO_ID,
  CHAVE_DO_ID_CANDIDATO,
  CHAVE_DO_SEGREDO,
  CHAVE_DO_SEGREDO_CANDIDATO,
  idDoCandidatoDaInstalacao,
  idDoWebhookDaInstalacao,
  segredoCandidatoDaInstalacao,
  segredoDoWebhookDaInstalacao,
  sincronizarWebhookDaInstalacao,
} from "./webhook-da-instalacao";
import { fimDaUrlDoNumero } from "./webhook-por-versao";
import { versaoDoSegredo } from "./webhook-v2";

export type VersaoDoWebhook = 1 | 2;

export class ErroDaTroca extends Error {
  constructor(readonly codigo: string) {
    super(`troca de versão do webhook: ${codigo}`);
  }
}

export interface ResultadoDaTroca {
  /** O webhook que entra na conversa depois da troca. */
  principal: { id: string; versao: VersaoDoWebhook };
  /** O da outra versão, guardado para voltar atrás. */
  anterior: { id: string | null; desligado: boolean };
  /** `false` = já estava na versão pedida; só o que faltava foi completado. */
  trocou: boolean;
}

/** A versão de um webhook da lista. A lista da v2 mostra os da v1 com `payloadVersion: 1`. */
function versaoDoWebhook(w: WebhookV2): VersaoDoWebhook {
  return w.payloadVersion === 2 ? 2 : 1;
}

async function desligar(credencial: CredencialDaV2, w: WebhookV2 | undefined): Promise<boolean> {
  if (!w) return false;
  if (!w.isActive) return true;
  try {
    await editarWebhookV2(credencial, w.id, { isActive: false });
    return true;
  } catch (erro) {
    logger.warn("[troca-de-versao] o webhook da outra versão não foi desligado; segue só arquivando", {
      detalhe: erro instanceof Error ? erro.message : String(erro),
    });
    return false;
  }
}

/**
 * A troca do webhook ÚNICO da instalação (as conexões de um clique).
 *
 * Pede os dois webhooks já registrados — o principal e o candidato — e as duas
 * versões diferentes. Depois da troca, o filtro de perfis do novo principal é
 * recalculado da base: as conexões que entraram durante a comparação só
 * atualizaram o da versão anterior.
 */
export async function trocarVersaoDaInstalacao(
  admin: SupabaseClient,
  credencial: CredencialDaV2,
  para: VersaoDoWebhook,
): Promise<ResultadoDaTroca> {
  const segredo = await segredoDoWebhookDaInstalacao();
  const segredoCandidato = await segredoCandidatoDaInstalacao();
  const id = await idDoWebhookDaInstalacao();
  const idCandidato = await idDoCandidatoDaInstalacao();
  if (!segredo || !segredoCandidato || !id || !idCandidato) throw new ErroDaTroca("sem_candidato");
  if (versaoDoSegredo(segredo) === versaoDoSegredo(segredoCandidato)) throw new ErroDaTroca("mesma_versao");

  // Os dois ids, classificados pela versão que o PROVEDOR diz — e não pela
  // chave em que estão gravados: uma troca que caiu no meio pode ter trocado
  // os segredos sem trocar os ids.
  const webhooks = await listarWebhooksV2(credencial);
  const doisWebhooks = [id, idCandidato].map((i) => webhooks.find((w) => w.id === i));
  const alvo = doisWebhooks.find((w) => w && versaoDoWebhook(w) === para);
  const outro = doisWebhooks.find((w) => w && versaoDoWebhook(w) !== para);
  if (!alvo) throw new ErroDaTroca("webhook_da_versao_pedida_nao_esta_no_provedor");

  if (!alvo.isActive) await editarWebhookV2(credencial, alvo.id, { isActive: true });

  const trocou = versaoDoSegredo(segredo) !== para;
  if (trocou) {
    const r = await gravarPelaTela(CHAVE_DO_SEGREDO, segredoCandidato, { ehSegredo: true, ator: null });
    if (!r.ok) throw new ErroDaTroca("segredo_nao_gravado");
    const r2 = await gravarPelaTela(CHAVE_DO_SEGREDO_CANDIDATO, segredo, { ehSegredo: true, ator: null });
    if (!r2.ok) {
      // Os dois segredos da mesma versão recusariam toda entrega da outra; o
      // principal volta ao de antes, e nada mudou.
      await gravarPelaTela(CHAVE_DO_SEGREDO, segredo, { ehSegredo: true, ator: null });
      throw new ErroDaTroca("segredo_nao_gravado");
    }
  }
  if (id !== alvo.id) {
    const r = await gravarPelaTela(CHAVE_DO_ID, alvo.id, { ehSegredo: false, ator: null });
    if (!r.ok) throw new ErroDaTroca("id_nao_gravado");
  }
  const idDoOutro = outro?.id ?? (id === alvo.id ? idCandidato : id);
  if (idCandidato !== idDoOutro) {
    const r = await gravarPelaTela(CHAVE_DO_ID_CANDIDATO, idDoOutro, { ehSegredo: false, ator: null });
    if (!r.ok) throw new ErroDaTroca("id_nao_gravado");
  }

  const desligado = await desligar(credencial, outro);
  await sincronizarWebhookDaInstalacao(admin, credencial.apiKey, { url: alvo.url, nome: "" });

  logger.info("[troca-de-versao] webhook da instalação na versão pedida", {
    para,
    trocou,
    anterior_desligado: desligado,
  });
  return { principal: { id: alvo.id, versao: para }, anterior: { id: idDoOutro, desligado }, trocou };
}

/**
 * A troca do webhook de um NÚMERO com chave própria. Os dois webhooks moram na
 * URL do número e são achados por ela — o da v1 pode ter sido colado à mão,
 * sem id gravado. Os segredos trocam de coluna num update só da linha.
 */
export async function trocarVersaoDaSessao(
  admin: SupabaseClient,
  credencial: CredencialDaV2,
  w: { organizationId: string; sessionId: string; para: VersaoDoWebhook },
): Promise<ResultadoDaTroca> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select(
      "webhook_secret_encrypted, zernio_webhook_candidato_secret_encrypted, webhook_path_token, zernio_webhook_id, zernio_account_id",
    )
    .eq("organization_id", w.organizationId)
    .eq("id", w.sessionId)
    .maybeSingle();
  if (error) throw new Error(`sessão não lida: ${error.message}`);
  const linha = data as {
    webhook_secret_encrypted: string | null;
    zernio_webhook_candidato_secret_encrypted: string | null;
    webhook_path_token: string | null;
    zernio_webhook_id: string | null;
    zernio_account_id: string | null;
  } | null;
  if (!linha?.webhook_secret_encrypted || !linha.zernio_webhook_candidato_secret_encrypted || !linha.webhook_path_token) {
    throw new ErroDaTroca("sem_candidato");
  }
  const segredo = await decryptWebhookSecret(admin, linha.webhook_secret_encrypted);
  const segredoCandidato = await decryptWebhookSecret(admin, linha.zernio_webhook_candidato_secret_encrypted);
  if (!segredo || !segredoCandidato) throw new ErroDaTroca("segredo_ilegivel");
  if (versaoDoSegredo(segredo) === versaoDoSegredo(segredoCandidato)) throw new ErroDaTroca("mesma_versao");

  const fim = fimDaUrlDoNumero(linha.webhook_path_token);
  const naUrl = (await listarWebhooksV2(credencial)).filter((h) => h.url.endsWith(fim));
  const alvo = naUrl.find((h) => versaoDoWebhook(h) === w.para);
  const outro = naUrl.find((h) => versaoDoWebhook(h) !== w.para);
  if (!alvo) throw new ErroDaTroca("webhook_da_versao_pedida_nao_esta_no_provedor");

  if (!alvo.isActive) {
    await editarWebhookV2(credencial, alvo.id, {
      isActive: true,
      ...(linha.zernio_account_id ? { accountIds: [linha.zernio_account_id] } : {}),
    });
  }

  const trocou = versaoDoSegredo(segredo) !== w.para;
  if (trocou || linha.zernio_webhook_id !== alvo.id) {
    const { error: erroDaTroca } = await admin
      .from("channel_sessions")
      .update({
        zernio_webhook_id: alvo.id,
        ...(trocou
          ? {
              webhook_secret_encrypted: linha.zernio_webhook_candidato_secret_encrypted,
              zernio_webhook_candidato_secret_encrypted: linha.webhook_secret_encrypted,
            }
          : {}),
      })
      .eq("organization_id", w.organizationId)
      .eq("id", w.sessionId);
    if (erroDaTroca) throw new Error(`troca não gravada: ${erroDaTroca.message}`);
  }

  const desligado = await desligar(credencial, outro);
  logger.info("[troca-de-versao] webhook do número na versão pedida", {
    session_id: w.sessionId,
    para: w.para,
    trocou,
    anterior_desligado: desligado,
  });
  return { principal: { id: alvo.id, versao: w.para }, anterior: { id: outro?.id ?? null, desligado }, trocou };
}
