/**
 * O webhook CANDIDATO: a assinatura da API v2 do provedor, criada AO LADO da
 * que entrega hoje, para as duas versões serem comparadas antes da troca.
 *
 * Enquanto ele é candidato, suas entregas são verificadas e arquivadas, nunca
 * processadas (`conferirEntregaDoCanal`, em `../inbound.ts`): quem entra na
 * conversa continua sendo a assinatura principal. Este módulo só CRIA e
 * DESCARTA o candidato; promovê-lo (trocar de lugar com a principal) é o passo
 * seguinte, depois de a comparação dizer que a tradução não perde nada.
 *
 * ─── Por que o segredo é guardado aqui, e não gerado por nós ───────────────
 *
 * Na v1 o CRM escolhia o segredo e o mandava na criação. Na v2 quem gera é o
 * provedor, e ele o devolve UMA vez, na resposta do `POST /v2/webhooks` — a
 * lista nunca mais o mostra. Por isso a criação e a gravação andam juntas, e
 * uma criação cujo segredo não foi gravado é desfeita na hora: um webhook que
 * entrega com segredo que ninguém tem seria recusado até o provedor desligá-lo.
 *
 * Os mesmos eventos da assinatura v1 (`EVENTOS_DO_WEBHOOK`): todos existem na
 * v2 com o mesmo nome — conferido contra a especificação publicada em
 * 12/12/2026. A comparação só é justa se as duas assinaturas ouvirem o mesmo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { gravarPelaTela, voltarAoAmbiente } from "@/lib/instalacao/config";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { chamarV2, proximoCursor, type CredencialDaV2, type PaginaDaV2 } from "./api-v2";
import { EVENTOS_DO_WEBHOOK } from "./conexao-pela-instalacao";
import { PREFIXO_DO_SEGREDO_V2 } from "./webhook-v2";
import {
  CHAVE_DO_ID_CANDIDATO,
  CHAVE_DO_SEGREDO_CANDIDATO,
  MAXIMO_DE_PERFIS_NO_FILTRO,
} from "./webhook-da-instalacao";

/** Um webhook da v2, como a lista e a criação o descrevem. */
export interface WebhookV2 {
  id: string;
  url: string;
  isActive: boolean;
  payloadVersion: number | null;
}

/**
 * O filtro de quem o webhook ouve: perfis (instalação) ou contas (número com
 * chave própria). `semFiltro` é a instalação acima do teto de perfis — o mesmo
 * desenho da v1 (`webhook-da-instalacao.ts`), e só por pedido explícito: lista
 * vazia por engano abriria o webhook para todas as contas.
 */
export type FiltroDoWebhook = { profileIds: string[] } | { accountIds: string[] } | { semFiltro: true };

export class ErroDoWebhookV2 extends Error {
  constructor(
    readonly operacao: string,
    readonly status: number,
    readonly codigo: string | null,
  ) {
    super(`webhook v2 (${operacao}): ${status}${codigo ? ` ${codigo}` : ""}`);
  }
}

/**
 * Cria o webhook na v2 e devolve id e segredo. Lança se o provedor recusar ou
 * se a resposta não trouxer um segredo `whsec_` — sem ele não há como verificar
 * entrega nenhuma.
 */
export async function criarWebhookV2(
  credencial: CredencialDaV2,
  w: { nome: string; url: string; filtro: FiltroDoWebhook },
): Promise<{ id: string; segredo: string }> {
  if (!("semFiltro" in w.filtro)) {
    const filtro = "profileIds" in w.filtro ? w.filtro.profileIds : w.filtro.accountIds;
    if (filtro.length > MAXIMO_DE_PERFIS_NO_FILTRO) {
      // Lista vazia no provedor quer dizer "todos": nunca a mandamos por engano.
      throw new ErroDoWebhookV2("criar", 0, "filtro_acima_do_teto");
    }
    if (filtro.length === 0) throw new ErroDoWebhookV2("criar", 0, "filtro_vazio");
  }
  const filtroNoCorpo = "semFiltro" in w.filtro ? {} : w.filtro;

  const r = await chamarV2<{ id?: unknown; secret?: unknown }>(credencial, "POST", "/webhooks", {
    corpo: {
      name: w.nome.slice(0, 50),
      url: w.url,
      events: [...EVENTOS_DO_WEBHOOK],
      isActive: true,
      ...filtroNoCorpo,
    },
    idempotente: true,
    tempoLimiteMs: 15_000,
  });
  if (!r.ok) throw new ErroDoWebhookV2("criar", r.status, r.erro.codigo);
  const id = typeof r.json?.id === "string" ? r.json.id : null;
  const segredo = typeof r.json?.secret === "string" ? r.json.secret : null;
  if (!id) throw new ErroDoWebhookV2("criar", r.status, "sem_id");
  if (!segredo?.startsWith(PREFIXO_DO_SEGREDO_V2)) {
    // Criou e não deu o segredo: desfaz, para não deixar um webhook entregando
    // o que ninguém consegue verificar.
    await apagarWebhookV2(credencial, id).catch(() => undefined);
    throw new ErroDoWebhookV2("criar", r.status, "sem_segredo");
  }
  return { id, segredo };
}

/**
 * Edita um webhook pela v2. Alcança também os da v1: a lista da v2 os mostra
 * (`payloadVersion: 1`) e o PATCH não muda a versão — é por ele que a troca liga
 * e desliga o webhook da outra versão sem apagá-lo. `isActive: true` num webhook
 * desligado o religa e zera a contagem de falhas.
 */
export async function editarWebhookV2(
  credencial: CredencialDaV2,
  id: string,
  campos: { isActive?: boolean; profileIds?: string[]; accountIds?: string[]; url?: string },
): Promise<void> {
  const r = await chamarV2(credencial, "PATCH", `/webhooks/${encodeURIComponent(id)}`, {
    corpo: campos,
    tempoLimiteMs: 15_000,
  });
  if (!r.ok) throw new ErroDoWebhookV2("editar", r.status, r.erro.codigo);
}

/** Apaga um webhook da v2. 404 é "já saiu": uma nova tentativa converge. */
export async function apagarWebhookV2(credencial: CredencialDaV2, id: string): Promise<void> {
  const r = await chamarV2(credencial, "DELETE", `/webhooks/${encodeURIComponent(id)}`, {
    tempoLimiteMs: 15_000,
  });
  if (!r.ok && r.status !== 404) throw new ErroDoWebhookV2("apagar", r.status, r.erro.codigo);
}

/** Todos os webhooks da equipe, de todas as páginas. */
export async function listarWebhooksV2(credencial: CredencialDaV2): Promise<WebhookV2[]> {
  const todos: WebhookV2[] = [];
  let cursor: string | null = null;
  // Teto de páginas: a equipe guarda no máximo 50 webhooks, que cabem numa
  // página de 100. O teto só existe para um cursor que não acabasse nunca.
  for (let pagina = 0; pagina < 5; pagina++) {
    const r: Awaited<ReturnType<typeof chamarV2<PaginaDaV2<Record<string, unknown>>>>> = await chamarV2<
      PaginaDaV2<Record<string, unknown>>
    >(credencial, "GET", "/webhooks", { consulta: { limit: 100, cursor }, tempoLimiteMs: 15_000 });
    if (!r.ok) throw new ErroDoWebhookV2("listar", r.status, r.erro.codigo);
    for (const w of r.json?.data ?? []) {
      if (typeof w.id !== "string" || typeof w.url !== "string") continue;
      todos.push({
        id: w.id,
        url: w.url,
        isActive: w.isActive !== false,
        payloadVersion: typeof w.payloadVersion === "number" ? w.payloadVersion : null,
      });
    }
    cursor = proximoCursor(r.json);
    if (!cursor) break;
  }
  return todos;
}

/**
 * O candidato da INSTALAÇÃO: o webhook v2 do endpoint único, com o mesmo filtro
 * de perfis da assinatura principal. Grava id e segredo em `platform_config`.
 *
 * Idempotente por URL: um candidato v2 que já entrega nesta URL é trocado por
 * um novo (o segredo dele não está mais em lugar nenhum se a gravação anterior
 * falhou, e não se lê de volta pela lista).
 */
export async function criarCandidatoDaInstalacao(
  credencial: CredencialDaV2,
  w: { url: string; nome: string; perfis: string[] },
): Promise<{ id: string; substituido: string | null }> {
  const velho = (await listarWebhooksV2(credencial)).find((h) => h.url === w.url && h.payloadVersion === 2);
  if (velho) await apagarWebhookV2(credencial, velho.id);

  const criado = await criarWebhookV2(credencial, {
    nome: w.nome,
    url: w.url,
    filtro: { profileIds: w.perfis },
  });
  const segredo = await gravarPelaTela(CHAVE_DO_SEGREDO_CANDIDATO, criado.segredo, { ehSegredo: true, ator: null });
  const id = segredo.ok
    ? await gravarPelaTela(CHAVE_DO_ID_CANDIDATO, criado.id, { ehSegredo: false, ator: null })
    : segredo;
  if (!segredo.ok || !id.ok) {
    await apagarWebhookV2(credencial, criado.id).catch(() => undefined);
    await voltarAoAmbiente(CHAVE_DO_SEGREDO_CANDIDATO);
    throw new ErroDoWebhookV2("gravar", 0, "segredo_nao_gravado");
  }
  return { id: criado.id, substituido: velho?.id ?? null };
}

/** Desfaz o candidato da instalação: apaga no provedor e esquece o segredo. */
export async function descartarCandidatoDaInstalacao(
  credencial: CredencialDaV2,
  idGravado: string | null,
): Promise<void> {
  if (idGravado) await apagarWebhookV2(credencial, idGravado);
  await voltarAoAmbiente(CHAVE_DO_SEGREDO_CANDIDATO);
  await voltarAoAmbiente(CHAVE_DO_ID_CANDIDATO);
}

/**
 * O candidato de um NÚMERO com chave própria: o webhook v2 na URL do token da
 * sessão, filtrado à conta, com o segredo gravado cifrado na sessão.
 *
 * O id não é guardado: a URL do token é única por sessão, e é por ela que a
 * promoção e o descarte o acham na lista.
 */
export async function criarCandidatoDaSessao(
  admin: SupabaseClient,
  credencial: CredencialDaV2,
  w: { organizationId: string; sessionId: string; url: string; accountId: string; nome: string },
): Promise<{ id: string; substituido: string | null }> {
  const velho = (await listarWebhooksV2(credencial)).find((h) => h.url === w.url && h.payloadVersion === 2);
  if (velho) await apagarWebhookV2(credencial, velho.id);

  const criado = await criarWebhookV2(credencial, {
    nome: w.nome,
    url: w.url,
    filtro: { accountIds: [w.accountId] },
  });
  try {
    const cifrado = await encryptWebhookSecret(admin, criado.segredo);
    // `null` = a cifra não está configurada. Gravar o segredo em claro não é
    // opção (falha fechada, como em toda escrita de segredo daqui).
    if (!cifrado) throw new ErroDoWebhookV2("gravar", 0, "cifra_indisponivel");
    const { error } = await admin
      .from("channel_sessions")
      .update({ zernio_webhook_candidato_secret_encrypted: cifrado })
      .eq("organization_id", w.organizationId)
      .eq("id", w.sessionId);
    if (error) throw new Error(error.message);
  } catch (erro) {
    await apagarWebhookV2(credencial, criado.id).catch(() => undefined);
    throw erro;
  }
  return { id: criado.id, substituido: velho?.id ?? null };
}

/** Desfaz o candidato de um número: apaga no provedor (pela URL) e esquece o segredo. */
export async function descartarCandidatoDaSessao(
  admin: SupabaseClient,
  credencial: CredencialDaV2,
  w: { organizationId: string; sessionId: string; url: string },
): Promise<void> {
  const achado = (await listarWebhooksV2(credencial)).find((h) => h.url === w.url && h.payloadVersion === 2);
  if (achado) await apagarWebhookV2(credencial, achado.id);
  const { error } = await admin
    .from("channel_sessions")
    .update({ zernio_webhook_candidato_secret_encrypted: null })
    .eq("organization_id", w.organizationId)
    .eq("id", w.sessionId);
  if (error) throw new Error(error.message);
}
