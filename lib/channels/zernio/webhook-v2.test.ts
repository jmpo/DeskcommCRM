import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { avisoDoEvento, saudeDoEvento } from "./avisos";
import { lerEnvelopeZernio } from "./envelope";
import { parseZernioEdicao, parseZernioInbound } from "./webhook";
import {
  ehEntregaV2,
  ehEnvelopeV2,
  lerCorpoDaEntrega,
  TOLERANCIA_DO_CARIMBO_S,
  traduzirEnvelopeV2,
  verifyZernioV2Signature,
  versaoDoSegredo,
} from "./webhook-v2";

// Segredo no formato do provedor: `whsec_` + base64 dos bytes da chave.
const CHAVE = Buffer.from("0123456789abcdef0123456789abcdef");
const SEGREDO = `whsec_${CHAVE.toString("base64")}`;
const AGORA_MS = 1_797_000_000_000;
const CARIMBO = String(Math.floor(AGORA_MS / 1000));

function assinar(id: string, carimbo: string, corpo: string, chave: Buffer = CHAVE): string {
  return `v1,${createHmac("sha256", chave).update(`${id}.${carimbo}.${corpo}`).digest("base64")}`;
}

function cabecalhos(corpo: string, extra: Record<string, string> = {}): Headers {
  return new Headers({
    "webhook-id": "evt_1",
    "webhook-timestamp": CARIMBO,
    "webhook-signature": assinar("evt_1", CARIMBO, corpo),
    ...extra,
  });
}

/** A mensagem recebida como a especificação v2 a descreve (`data.object`). */
function recebidaV2(objeto: Record<string, unknown> = {}, metadata?: Record<string, unknown>) {
  return {
    id: "evt_1",
    type: "message.received",
    apiVersion: 2,
    createdAt: "2026-12-12T03:00:00.000Z",
    data: {
      ...(metadata ? { metadata } : {}),
      object: {
        id: "wamid.HBgM",
        conversationId: "conv_1",
        accountId: "conta_1",
        platform: "whatsapp",
        direction: "incoming",
        message: "Hola, quiero el pico",
        senderId: "595981000111",
        senderName: "Cliente",
        senderPhoneNumber: "+595981000111",
        sentVia: null,
        attachments: [],
        sentAt: "2026-12-12T02:59:58.000Z",
        ...objeto,
      },
    },
  };
}

describe("assinatura Standard Webhooks da v2", () => {
  const corpo = JSON.stringify(recebidaV2());

  it("confere a assinatura certa dentro da janela", () => {
    expect(verifyZernioV2Signature(corpo, cabecalhos(corpo), SEGREDO, AGORA_MS)).toBe(true);
  });

  it("recusa corpo adulterado, segredo errado e segredo sem o prefixo whsec_", () => {
    expect(verifyZernioV2Signature(`${corpo} `, cabecalhos(corpo), SEGREDO, AGORA_MS)).toBe(false);
    const outro = `whsec_${Buffer.from("outra-chave-de-32-bytes-xxxxxxxx").toString("base64")}`;
    expect(verifyZernioV2Signature(corpo, cabecalhos(corpo), outro, AGORA_MS)).toBe(false);
    // O texto do segredo NÃO é a chave: quem assinasse com ele erraria.
    expect(verifyZernioV2Signature(corpo, cabecalhos(corpo), CHAVE.toString("base64"), AGORA_MS)).toBe(false);
  });

  it("assina id, carimbo e corpo juntos: trocar o id invalida", () => {
    const h = cabecalhos(corpo, { "webhook-id": "evt_outro" });
    expect(verifyZernioV2Signature(corpo, h, SEGREDO, AGORA_MS)).toBe(false);
  });

  it("recusa carimbo fora da janela, nos dois sentidos, e carimbo que não é número", () => {
    const fora = (AGORA_MS / 1000 + TOLERANCIA_DO_CARIMBO_S + 5) * 1000;
    expect(verifyZernioV2Signature(corpo, cabecalhos(corpo), SEGREDO, fora)).toBe(false);
    const antes = (AGORA_MS / 1000 - TOLERANCIA_DO_CARIMBO_S - 5) * 1000;
    expect(verifyZernioV2Signature(corpo, cabecalhos(corpo), SEGREDO, antes)).toBe(false);
    const h = cabecalhos(corpo, { "webhook-timestamp": "ontem" });
    expect(verifyZernioV2Signature(corpo, h, SEGREDO, AGORA_MS)).toBe(false);
  });

  it("aceita quando UMA das assinaturas do cabeçalho confere (troca de segredo em andamento)", () => {
    const velha = assinar("evt_1", CARIMBO, corpo, Buffer.from("chave-velha-chave-velha-chave-ve"));
    const h = cabecalhos(corpo, { "webhook-signature": `${velha} ${assinar("evt_1", CARIMBO, corpo)}` });
    expect(verifyZernioV2Signature(corpo, h, SEGREDO, AGORA_MS)).toBe(true);
  });

  it("não lança com cabeçalho malformado — recusa", () => {
    for (const valor of ["", "v1,", "v2,abc", "lixo", "v1,%%%"]) {
      const h = cabecalhos(corpo, { "webhook-signature": valor });
      expect(verifyZernioV2Signature(corpo, h, SEGREDO, AGORA_MS)).toBe(false);
    }
    expect(verifyZernioV2Signature(corpo, new Headers(), SEGREDO, AGORA_MS)).toBe(false);
  });

  it("a versão vem do segredo e do cabeçalho", () => {
    expect(versaoDoSegredo(SEGREDO)).toBe(2);
    expect(versaoDoSegredo("a".repeat(64))).toBe(1);
    expect(ehEntregaV2(cabecalhos(corpo))).toBe(true);
    expect(ehEntregaV2(new Headers({ "x-zernio-signature": "abc" }))).toBe(false);
  });
});

describe("tradução da entrega v2 para a forma v1", () => {
  it("o corpo da v1 passa intacto", () => {
    const v1 = { event: "message.received", message: { id: "m" } };
    expect(traduzirEnvelopeV2(v1)).toBe(v1);
    expect(ehEnvelopeV2(v1)).toBe(false);
    expect(traduzirEnvelopeV2(null)).toBeNull();
  });

  it("mensagem recebida: o wamid, a thread, a conta e o telefone chegam onde a ingestão os lê", () => {
    const leitura = lerEnvelopeZernio(JSON.stringify(recebidaV2()));
    expect(leitura.ok).toBe(true);
    if (!leitura.ok) return;
    const m = parseZernioInbound(leitura.envelope);
    expect(m).toMatchObject({
      direction: "inbound",
      kind: "message",
      conversationId: "conv_1",
      externalId: "wamid.HBgM",
      accountId: "conta_1",
      text: "Hola, quiero el pico",
      sentAt: "2026-12-12T02:59:58.000Z",
    });
    expect(m?.identity).toMatchObject({
      phone: "+595981000111",
      displayName: "Cliente",
      anchor: { kind: "phone", value: "+595981000111" },
    });
  });

  it("sem telefone exposto, o senderId é o BSUID e vira a âncora", () => {
    const corpo = recebidaV2({ senderId: "PY.1383674957068636", senderPhoneNumber: undefined });
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    expect(parseZernioInbound(leitura.envelope)?.identity).toMatchObject({
      phone: null,
      bsuid: "PY.1383674957068636",
      anchor: { kind: "bsuid", value: "PY.1383674957068636" },
    });
  });

  it("um BSUID que a entrega real traga em campo próprio é repassado e vence o telefone", () => {
    const corpo = recebidaV2({ businessScopedUserId: "PY.99" });
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    expect(parseZernioInbound(leitura.envelope)?.identity.anchor).toEqual({ kind: "bsuid", value: "PY.99" });
  });

  it("anúncio e pino vêm de data.metadata — o mesmo nível do evento que a v1 usava", () => {
    const referral = { source_id: "ad_1", ctwa_clid: "clid" };
    const corpo = recebidaV2({}, { referral, location: { latitude: -25.3, longitude: -57.6 } });
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    const m = parseZernioInbound(leitura.envelope);
    expect(m?.referral).toEqual(referral);
    expect(m?.location).toMatchObject({ latitude: -25.3, longitude: -57.6 });
  });

  it("anexo: tipo e URL; texto nulo (conteúdo não guardado) não derruba a leitura", () => {
    const corpo = recebidaV2({
      message: null,
      attachments: [{ type: "image", url: "https://api.zernio.com/v2/media/1", payload: { voice: false } }],
    });
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    const m = parseZernioInbound(leitura.envelope);
    expect(m?.text).toBeNull();
    expect(m?.attachments).toEqual([{ type: "image", url: "https://api.zernio.com/v2/media/1" }]);
  });

  it("outra plataforma da mesma conta continua fora", () => {
    const leitura = lerEnvelopeZernio(JSON.stringify(recebidaV2({ platform: "instagram" })));
    if (!leitura.ok) throw new Error("contrato");
    expect(parseZernioInbound(leitura.envelope)).toBeNull();
  });

  it("saída: sentVia passa; o remetente (nós) nunca vira o contato", () => {
    const corpo = {
      ...recebidaV2({ direction: "outgoing", sentVia: "api", senderId: "595974386286" }),
      type: "message.sent",
    };
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    const m = parseZernioInbound(leitura.envelope);
    expect(m).toMatchObject({ direction: "outbound", kind: "message", status: "sent", sentVia: "api" });
    // A v2 não traz o participante da saída (ver o cabeçalho de webhook-v2.ts):
    // sem identidade, e NUNCA o número da empresa.
    expect(m?.identity.phone).toBeNull();
    expect(m?.identity.anchor).toBeNull();
  });

  it("entregue e lida: o desfecho e QUANDO ele aconteceu, do próprio objeto", () => {
    for (const [tipo, campo, status] of [
      ["message.delivered", "deliveredAt", "delivered"],
      ["message.read", "readAt", "read"],
    ] as const) {
      const corpo = {
        ...recebidaV2({ direction: "outgoing", [campo]: "2026-12-12T03:01:00.000Z" }),
        type: tipo,
      };
      const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
      if (!leitura.ok) throw new Error("contrato");
      expect(parseZernioInbound(leitura.envelope)).toMatchObject({
        kind: "status",
        status,
        statusAt: "2026-12-12T03:01:00.000Z",
        externalId: "wamid.HBgM",
      });
    }
  });

  it("falha: o código da plataforma (número) e a explicação chegam ao operador", () => {
    const corpo = {
      ...recebidaV2({
        direction: "outgoing",
        deliveryError: { code: 131047, title: "Re-engagement message", message: "Mais de 24 h" },
      }),
      type: "message.failed",
    };
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    expect(parseZernioInbound(leitura.envelope)).toMatchObject({
      kind: "status",
      status: "failed",
      errorReason: "131047 — Re-engagement message — Mais de 24 h",
    });
  });

  it("edição e apagamento chegam a parseZernioEdicao pelo wamid", () => {
    const editada = { ...recebidaV2({ message: "texto novo", isEdited: true }), type: "message.edited" };
    const l1 = lerEnvelopeZernio(JSON.stringify(editada));
    if (!l1.ok) throw new Error("contrato");
    expect(parseZernioEdicao(l1.envelope)).toEqual({
      externalId: "wamid.HBgM",
      tipo: "edited",
      body: "texto novo",
    });
    const apagada = { ...recebidaV2({ message: null, isDeleted: true }), type: "message.deleted" };
    const l2 = lerEnvelopeZernio(JSON.stringify(apagada));
    if (!l2.ok) throw new Error("contrato");
    expect(parseZernioEdicao(l2.envelope)).toMatchObject({ externalId: "wamid.HBgM", tipo: "deleted" });
  });

  it("revisão de modelo: nome, estado e motivo do jeito que o aviso e o espelho leem", () => {
    const corpo = {
      id: "evt_2",
      type: "whatsapp.template.status_updated",
      apiVersion: 2,
      createdAt: "2026-12-12T03:00:00.000Z",
      data: {
        accountId: "conta_1",
        reason: "NONE",
        object: { id: "1234", name: "bienvenida", language: "es", status: "REJECTED", rejectedReason: "INVALID_FORMAT" },
      },
    };
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    expect(leitura.envelope.accountId).toBe("conta_1");
    expect(avisoDoEvento(leitura.envelope)).toMatchObject({
      kind: "channel_template_review",
      title: 'Modelo "bienvenida": REJECTED',
      body: "INVALID_FORMAT",
    });
  });

  it("evento de número: sem conta (roteado pelo telefone, como na v1) e com o motivo", () => {
    const corpo = {
      id: "evt_3",
      type: "whatsapp.number.suspended",
      apiVersion: 2,
      createdAt: "2026-12-12T03:00:00.000Z",
      data: { reason: "payment_failed", object: { id: "pn_1", phoneNumber: "+595974386286", status: "suspended" } },
    };
    const leitura = lerEnvelopeZernio(JSON.stringify(corpo));
    if (!leitura.ok) throw new Error("contrato");
    expect(leitura.envelope.account).toBeUndefined();
    expect(leitura.envelope.number?.phoneNumber).toBe("+595974386286");
    expect(avisoDoEvento(leitura.envelope)).toMatchObject({ severity: "critical", body: "payment_failed" });
    expect(saudeDoEvento(leitura.envelope)).toMatchObject({ status: "FAILED" });
  });

  it("conta desconectada: a conta do evento é a do objeto e a saúde vira STOPPED", () => {
    const corpo = {
      id: "evt_4",
      type: "account.disconnected",
      apiVersion: 2,
      createdAt: "2026-12-12T03:00:00.000Z",
      data: {
        reason: { type: "unintentional", message: "Token recusado" },
        object: { id: "conta_1", platform: "whatsapp", status: "disconnected" },
      },
    };
    const corpoLido = lerCorpoDaEntrega(JSON.stringify(corpo));
    expect(corpoLido).toMatchObject({ event: "account.disconnected", account: { id: "conta_1" } });
    expect(saudeDoEvento(corpoLido)).toMatchObject({ status: "STOPPED" });
  });

  it("evento que não interessa (reação) só leva o nome e a conta", () => {
    const corpo = {
      id: "evt_5",
      type: "reaction.received",
      apiVersion: 2,
      createdAt: "2026-12-12T03:00:00.000Z",
      data: { object: { accountId: "conta_1", emoji: "👍" } },
    };
    expect(lerCorpoDaEntrega(JSON.stringify(corpo))).toEqual({
      event: "reaction.received",
      timestamp: "2026-12-12T03:00:00.000Z",
      accountId: "conta_1",
      account: { id: "conta_1", accountId: "conta_1" },
    });
  });

  it("corpo que não é JSON de objeto: lerCorpoDaEntrega devolve null", () => {
    expect(lerCorpoDaEntrega("não é json")).toBeNull();
    expect(lerCorpoDaEntrega("[1,2]")).toBeNull();
  });
});
