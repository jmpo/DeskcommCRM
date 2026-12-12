/**
 * O webhook de um NÚMERO com chave própria, na versão da API em que ele entrega.
 *
 * Até a troca de versão (`./troca-de-versao.ts`) todo número entregava pela v1,
 * e `garantirWebhook`/`apagarWebhook` (em `./conexao-pela-instalacao.ts`) eram
 * o caminho inteiro. Depois dela convivem, na MESMA URL do número, o webhook da
 * v2 (o principal, que entra na conversa) e o da v1 (desligado, guardado para
 * voltar atrás). O que decide qual é qual é o SEGREDO em vigor da sessão: o da
 * v2 começa por `whsec_` (`versaoDoSegredo`).
 *
 * Por que isso não pode ficar com o caminho da v1:
 *
 *   - reconectar o mesmo número com o segredo da v2 faria `garantirWebhook`
 *     achar pela URL o webhook da v1 desligado, RELIGÁ-LO e gravar o id dele
 *     como principal — duas versões entregando, e o id errado na sessão;
 *   - o `webhooks/settings` da v1 não é o dono de um webhook da v2: apagar pelo
 *     caminho da v1 o id de um webhook da v2 não tem resultado documentado.
 *
 * Tudo aqui fala só com o provedor: quem grava no banco é `../connect.ts`.
 */
import { garantirWebhook, apagarWebhook } from "./conexao-pela-instalacao";
import { zernioBaseUrl } from "./credentials";
import {
  apagarWebhookV2,
  criarWebhookV2,
  editarWebhookV2,
  listarWebhooksV2,
} from "./webhook-candidato";
import { versaoDoSegredo } from "./webhook-v2";

/** O fim da URL do webhook de um número: `…/api/v1/webhooks/channel/<token>`. */
export function fimDaUrlDoNumero(token: string): string {
  return `/channel/${token}`;
}

export interface WebhookGarantido {
  id: string;
  /**
   * O segredo que o provedor gerou ao CRIAR um webhook da v2 — o principal da
   * v2 tinha sumido do provedor, e o segredo gravado não assina mais nada. Quem
   * chama grava este no lugar dele. `null` = o segredo gravado continua valendo.
   */
  segredoCriado: string | null;
}

/**
 * Deixa o webhook deste número entregando, filtrado à conta, na versão do
 * segredo em vigor.
 *
 * Segredo novo (conexão nova ou conta trocada) ou da v1: o caminho de sempre.
 * Instalação nova nasce na v1; a v2 entra só pela troca de versão.
 */
export async function garantirWebhookDoNumero(
  chave: string,
  w: { url: string; segredo: string; segredoNovo: boolean; accountId: string; nome: string },
): Promise<WebhookGarantido> {
  if (w.segredoNovo || versaoDoSegredo(w.segredo) === 1) {
    return { id: await garantirWebhook(chave, w), segredoCriado: null };
  }
  const credencial = { apiKey: chave, baseUrl: zernioBaseUrl() };
  const achada = (await listarWebhooksV2(credencial)).find((h) => h.url === w.url && h.payloadVersion === 2);
  if (achada) {
    await editarWebhookV2(credencial, achada.id, { accountIds: [w.accountId], isActive: true });
    return { id: achada.id, segredoCriado: null };
  }
  const criado = await criarWebhookV2(credencial, {
    nome: w.nome,
    url: w.url,
    filtro: { accountIds: [w.accountId] },
  });
  return { id: criado.id, segredoCriado: criado.segredo };
}

/**
 * Apaga o webhook principal de um número, pela API da versão dele. A versão é a
 * do segredo em vigor da sessão — é ele que assina o que o webhook entrega.
 */
export async function apagarWebhookDoNumero(
  chave: string,
  w: { id: string; versao: 1 | 2 },
): Promise<void> {
  if (w.versao === 2) {
    await apagarWebhookV2({ apiKey: chave, baseUrl: zernioBaseUrl() }, w.id);
    return;
  }
  await apagarWebhook(chave, w.id);
}

/**
 * Apaga os OUTROS webhooks na URL deste número — o da versão que não é a
 * principal (o candidato da troca, ou o da versão anterior guardado depois
 * dela). Só faz sentido quando a sessão tem um candidato: sem ele, nenhum
 * webhook da outra versão foi criado pelo CRM.
 *
 * A URL some com a conexão (o token gira na exclusão): um webhook que sobrasse
 * nela entregaria para um endereço que recusa tudo até o provedor desligá-lo.
 */
export async function apagarOutrasVersoesDoNumero(
  chave: string,
  w: { token: string; exceto: string | null },
): Promise<number> {
  const credencial = { apiKey: chave, baseUrl: zernioBaseUrl() };
  const fim = fimDaUrlDoNumero(w.token);
  const outros = (await listarWebhooksV2(credencial)).filter((h) => h.url.endsWith(fim) && h.id !== w.exceto);
  for (const h of outros) {
    if (h.payloadVersion === 2) await apagarWebhookV2(credencial, h.id);
    else await apagarWebhook(chave, h.id);
  }
  return outros.length;
}
