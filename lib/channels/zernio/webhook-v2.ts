/**
 * A entrega da API v2 do provedor intermediado — assinatura e tradução.
 *
 * PURO, como o vizinho `./webhook.ts`: nada aqui toca banco, rede ou relógio
 * (o relógio entra por parâmetro). A rota faz o efeito; aqui se decide o que a
 * entrega diz.
 *
 * ─── Por que a v2 não é "a mesma coisa com outro cabeçalho" ─────────────────
 *
 * Um webhook criado na v1 entrega o formato v1 PARA SEMPRE, assinado em
 * `X-Zernio-Signature` (HMAC-SHA256 hex do corpo, com o segredo que NÓS
 * escolhemos). Para receber a v2 é preciso criar OUTRO webhook
 * (`POST /v2/webhooks`), e ele muda três coisas de uma vez:
 *
 *   - a assinatura é Standard Webhooks: `webhook-id`, `webhook-timestamp` e
 *     `webhook-signature` (`v1,` + base64 do HMAC-SHA256 de
 *     `{id}.{timestamp}.{corpo}`), com a chave nos BYTES do base64 depois de
 *     `whsec_` — não no texto do segredo;
 *   - o segredo é do PROVEDOR: ele o gera e o devolve uma vez, na criação;
 *   - o corpo é outro: `{ id, type, apiVersion: 2, createdAt, data: { object,
 *     metadata } }`, com a mensagem em `data.object`.
 *
 * ─── Por que TRADUZIR para a forma v1, e não reescrever a ingestão ──────────
 *
 * A ingestão (`./ingest.ts`), os avisos (`./avisos.ts`), a edição e o
 * reprocessamento do arquivo leem a forma v1 e carregam anos de conserto medido
 * em produção (identidade pela thread, eco de envio, pino, anúncio). Traduzir
 * na ENTRADA — no único leitor do corpo, `lerEnvelopeZernio` — deixa todo esse
 * conhecimento valendo para as duas versões, e a comparação entre elas
 * (o modo sombra, ver `../inbound.ts`) mede exatamente a tradução.
 *
 * ─── O que a v2 NÃO traz, pela especificação publicada ──────────────────────
 *
 * Medido contra `openapi-v2.yaml` em 12/12/2026, e por isso marcado aqui em vez
 * de inventado:
 *
 *   - `businessScopedUserId`: a v2 só tem `senderId` (o telefone sem `+`
 *     quando a pessoa o expõe, senão o BSUID) e `senderPhoneNumber`. Quando o
 *     telefone vem, o BSUID some, e a âncora do contato passa de `lid:` a
 *     `phone:` — a thread continua resolvendo primeiro (`ingest.ts`);
 *   - o participante da conversa numa mensagem de SAÍDA (`conversation.
 *     participantId` na v1): sem ele, o eco de um envio feito fora do CRM para
 *     uma thread que o CRM não conhece fica sem identidade;
 *   - `broadcastId`: o eco da transmissão de campanha não diz de qual foi.
 *
 * Se a entrega real trouxer algum deles (a especificação pode estar atrás do
 * fio), a tradução repassa. É isso que o modo sombra existe para medir antes de
 * a v2 virar a entrada principal.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Cabeçalhos da assinatura Standard Webhooks. */
export const CABECALHO_ID_V2 = "webhook-id";
export const CABECALHO_CARIMBO_V2 = "webhook-timestamp";
export const CABECALHO_ASSINATURA_V2 = "webhook-signature";

/** O prefixo do segredo que o provedor devolve na criação do webhook v2. */
export const PREFIXO_DO_SEGREDO_V2 = "whsec_";

/**
 * Quanto um carimbo pode estar longe do relógio. A documentação manda recusar o
 * que tem "mais do que alguns minutos"; 5 min é o padrão da especificação
 * Standard Webhooks. Cada nova tentativa do provedor é assinada de novo, com
 * carimbo novo — a janela não recusa reentrega, só replay de entrega capturada.
 */
export const TOLERANCIA_DO_CARIMBO_S = 5 * 60;

/** A versão do formato que um segredo assina: o da v2 começa por `whsec_`. */
export function versaoDoSegredo(secret: string): 1 | 2 {
  return secret.startsWith(PREFIXO_DO_SEGREDO_V2) ? 2 : 1;
}

/** A entrega veio assinada à moda da v2? Decide pelo cabeçalho, sem ler o corpo. */
export function ehEntregaV2(headers: Headers): boolean {
  return headers.get(CABECALHO_ASSINATURA_V2) !== null;
}

/**
 * Assinatura Standard Webhooks. `false` para qualquer peça ausente, malformada
 * ou fora da janela — nunca lança: um throw aqui viraria 500 em vez de 401.
 */
export function verifyZernioV2Signature(
  rawBody: string,
  headers: Headers,
  secret: string,
  agoraMs: number = Date.now(),
): boolean {
  if (!secret.startsWith(PREFIXO_DO_SEGREDO_V2)) return false;
  const id = headers.get(CABECALHO_ID_V2);
  const carimbo = headers.get(CABECALHO_CARIMBO_V2);
  const assinaturas = headers.get(CABECALHO_ASSINATURA_V2);
  if (!id || !carimbo || !assinaturas) return false;

  if (!/^\d{1,12}$/.test(carimbo)) return false;
  if (Math.abs(agoraMs / 1000 - Number(carimbo)) > TOLERANCIA_DO_CARIMBO_S) return false;

  const chave = Buffer.from(secret.slice(PREFIXO_DO_SEGREDO_V2.length), "base64");
  if (chave.length === 0) return false;
  const esperada = createHmac("sha256", chave).update(`${id}.${carimbo}.${rawBody}`, "utf8").digest();

  // O cabeçalho pode trazer VÁRIAS assinaturas separadas por espaço (troca de
  // segredo em andamento): basta uma conferir. Tamanho comparado antes, porque
  // `timingSafeEqual` lança com buffers de tamanhos diferentes.
  return assinaturas.split(" ").some((parte) => {
    if (!parte.startsWith("v1,")) return false;
    const recebida = Buffer.from(parte.slice(3), "base64");
    return recebida.length === esperada.length && timingSafeEqual(recebida, esperada);
  });
}

type Bruto = Record<string, unknown>;
const obj = (v: unknown): Bruto | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** O corpo é da v2? `apiVersion: 2`, `type` texto e `data` objeto. */
export function ehEnvelopeV2(valor: unknown): boolean {
  const p = obj(valor);
  return !!p && p.apiVersion === 2 && typeof p.type === "string" && obj(p.data) !== null;
}

/** Telefone sem `+` (como a v2 manda em `senderId`): 8 a 15 dígitos. */
const SO_DIGITOS = /^\d{8,15}$/;

/**
 * A entrega da v2 na forma da v1, que é a que os leitores deste canal entendem.
 * Qualquer outra coisa volta INTACTA — inclusive o corpo da v1, que é o caso
 * comum enquanto as duas versões convivem.
 */
export function traduzirEnvelopeV2(valor: unknown): unknown {
  if (!ehEnvelopeV2(valor)) return valor;
  const p = valor as Bruto;
  const evento = p.type as string;
  const data = p.data as Bruto;
  const o = obj(data.object) ?? {};

  if (evento.startsWith("message.")) return mensagemNaFormaV1(evento, p, data, o);

  if (evento.startsWith("whatsapp.template.")) {
    const conta = str(data.accountId);
    return {
      event: evento,
      timestamp: str(p.createdAt),
      ...daConta(conta),
      template: {
        id: str(o.id),
        name: str(o.name),
        language: str(o.language),
        status: str(o.status),
        // A v1 mandava o motivo em `template.reason`; a v2 o separa em
        // `rejectedReason` (do modelo) e `data.reason` (do evento, `NONE`
        // quando não há). Os dois querem dizer a mesma coisa para o aviso.
        reason: str(o.rejectedReason) ?? str(data.reason),
      },
    };
  }

  if (evento.startsWith("whatsapp.number.")) {
    // Evento de NÚMERO não traz conta, nem na v1: é roteado pelo telefone
    // (`../inbound.ts`). Acrescentar a conta aqui mudaria de quem a guarda acha
    // que ele é — fica de fora de propósito.
    const motivo = str(data.reason);
    return {
      event: evento,
      timestamp: str(p.createdAt),
      reason: motivo,
      number: { phoneNumber: str(o.phoneNumber), reason: motivo },
    };
  }

  if (evento.startsWith("account.")) {
    const conta = str(o.id);
    return {
      event: evento,
      timestamp: str(p.createdAt),
      ...daConta(conta, str(o.platform)),
      reason: str(obj(data.reason)?.message),
    };
  }

  // O resto (reação, comentário, conversa, o que vier depois): só o nome e a
  // conta, que é o que a guarda de conta e a ingestão precisam para ignorá-lo
  // do mesmo jeito que ignoravam na v1.
  return { event: evento, timestamp: str(p.createdAt), ...daConta(str(o.accountId)) };
}

function daConta(conta: string | null, plataforma?: string | null): Bruto {
  if (!conta) return {};
  return {
    accountId: conta,
    account: { id: conta, accountId: conta, ...(plataforma ? { platform: plataforma } : {}) },
  };
}

function mensagemNaFormaV1(evento: string, p: Bruto, data: Bruto, o: Bruto): Bruto {
  const conta = str(o.accountId);
  const saida = str(o.direction) === "outgoing";
  const erro = obj(o.deliveryError);

  // `statusAt` da v1 é QUANDO o desfecho aconteceu no WhatsApp; na v2 ele mora
  // no próprio objeto (`deliveredAt`/`readAt`). O carimbo do evento fica de
  // reserva, como `timestamp` era na v1.
  const quando =
    evento === "message.delivered"
      ? str(o.deliveredAt)
      : evento === "message.read"
        ? str(o.readAt)
        : null;

  const anexos = Array.isArray(o.attachments) ? o.attachments : [];

  return {
    event: evento,
    timestamp: str(p.createdAt),
    ...(quando ? { statusAt: quando } : {}),
    ...daConta(conta),
    // Referral do anúncio e pino moram em `data.metadata` na v2 — o mesmo
    // lugar (nível do EVENTO) em que a v1 os punha em `metadata`.
    metadata: obj(data.metadata) ?? null,
    ...(erro
      ? {
          error: {
            code: typeof erro.code === "number" || typeof erro.code === "string" ? erro.code : null,
            title: str(erro.title),
            explanation: str(erro.message),
          },
        }
      : {}),
    message: {
      // A v2 só tem o id da PLATAFORMA (o wamid) — o mesmo que a v1 mandava em
      // `platformMessageId` e que o CRM guarda em `external_id`.
      id: str(o.id),
      platformMessageId: str(o.id),
      conversationId: str(o.conversationId),
      platform: str(o.platform),
      direction: str(o.direction),
      text: str(o.message),
      content: str(o.message),
      sentAt: str(o.sentAt) ?? str(o.createdAt),
      attachments: anexos
        .map((a) => obj(a))
        .filter((a): a is Bruto => a !== null)
        .map((a) => ({ type: str(a.type), url: str(a.url), ...(obj(a.payload) ? { payload: a.payload } : {}) })),
      ...(saida ? {} : { sender: remetenteNaFormaV1(o) }),
      sentVia: str(o.sentVia),
      // Ausente na especificação; repassado se a entrega real o trouxer.
      broadcastId: str(o.broadcastId),
      ...(obj(o.metadata) ? { metadata: o.metadata } : {}),
    },
  };
}

/**
 * O remetente de uma mensagem recebida, nos campos da v1.
 *
 * `senderId` é o telefone sem `+` quando a pessoa o expõe, e o BSUID quando não
 * expõe (a mesma regra que a v1 documentava para `sender.id`). Um objeto
 * `sender` completo, se a entrega real o trouxer, vence — é a forma rica.
 */
function remetenteNaFormaV1(o: Bruto): Bruto {
  const rico = obj(o.sender) ?? {};
  const id = str(o.senderId);
  const telefoneDoId = id && SO_DIGITOS.test(id) ? `+${id}` : null;
  const bsuidDoId = id && !SO_DIGITOS.test(id) ? id : null;
  return {
    phoneNumber: str(rico.phoneNumber) ?? str(o.senderPhoneNumber) ?? telefoneDoId,
    businessScopedUserId: str(rico.businessScopedUserId) ?? str(o.businessScopedUserId) ?? bsuidDoId,
    whatsappUsername: str(rico.whatsappUsername) ?? str(o.whatsappUsername),
    name: str(rico.name) ?? str(o.senderName),
  };
}

/**
 * O corpo cru da entrega como objeto JÁ traduzido, ou `null` quando não é JSON
 * de objeto. Para quem só precisa do cabeçalho do evento (nome, conta, número)
 * antes da leitura completa.
 */
export function lerCorpoDaEntrega(rawBody: string): Bruto | null {
  let cru: unknown;
  try {
    cru = JSON.parse(rawBody);
  } catch {
    return null;
  }
  return obj(traduzirEnvelopeV2(cru));
}
