/**
 * `conferirEntregaDoCanal` — a troca do webhook do provedor intermediado para a
 * API v2, com as duas assinaturas convivendo.
 *
 * O que este arquivo prova, com banco e cifra dublados:
 *   1. a entrega da versão da PRINCIPAL é conferida pelo segredo principal e
 *      processa — sem consultar o banco (a entrega de todo dia não paga nada);
 *   2. a entrega da outra versão é conferida pelo CANDIDATO e marcada sombra:
 *      arquivada, nunca processada;
 *   3. o candidato vem de quem chama (a instalação) ou da sessão (rota por
 *      token), sempre filtrado pela organização e pela sessão;
 *   4. depois da promoção (principal = v2), a v1 é que vira sombra;
 *   5. sem candidato da versão certa, ou com o banco fora, a entrega é recusada
 *      — e nada lança.
 */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { conferirEntregaDoCanal, type InboundWebhookInput } from "@/lib/channels/inbound";

const SEGREDO_V1 = "segredo-da-sessao-v1-0123456789abcdef";
const CHAVE_V2 = Buffer.from("chave-do-candidato-v2-de-32-byte");
const SEGREDO_V2 = `whsec_${CHAVE_V2.toString("base64")}`;
const CIFRADO_V2 = "\\xc1f2a2";

const sessao: InboundWebhookInput["session"] = {
  id: "sess-1",
  organization_id: "org-1",
  provider: "zernio",
};

function v1(corpo: string, segredo = SEGREDO_V1): Headers {
  return new Headers({ "x-zernio-signature": createHmac("sha256", segredo).update(corpo).digest("hex") });
}

function v2(corpo: string, chave = CHAVE_V2): Headers {
  const carimbo = String(Math.floor(Date.now() / 1000));
  const assinatura = createHmac("sha256", chave).update(`evt_1.${carimbo}.${corpo}`).digest("base64");
  return new Headers({
    "webhook-id": "evt_1",
    "webhook-timestamp": carimbo,
    "webhook-signature": `v1,${assinatura}`,
  });
}

/** Banco dublado: a coluna do candidato e a decifra. */
function banco(candidatoCifrado: string | null, opcoes: { falha?: boolean } = {}) {
  const filtros: Array<Record<string, unknown>> = [];
  const admin = {
    from: (tabela: string) => {
      const f: Record<string, unknown> = { tabela };
      filtros.push(f);
      const q = {
        select: (c: string) => ((f.select = c), q),
        eq: (k: string, v: unknown) => ((f[k] = v), q),
        maybeSingle: async () =>
          opcoes.falha
            ? { data: null, error: { message: "banco fora" } }
            : { data: { zernio_webhook_candidato_secret_encrypted: candidatoCifrado }, error: null },
      };
      return q;
    },
    rpc: async (fn: string, args: { ciphertext: string }) =>
      fn === "fn_decrypt_oauth" && args.ciphertext === CIFRADO_V2
        ? { data: SEGREDO_V2, error: null }
        : { data: null, error: { message: "não abre" } },
  };
  return { admin: admin as never, filtros };
}

const CORPO = JSON.stringify({ event: "message.received" });

beforeEach(() => vi.clearAllMocks());

describe("a principal processa", () => {
  it("v1 com segredo v1: válida, não é sombra, e o banco não é consultado", async () => {
    const { admin, filtros } = banco(CIFRADO_V2);
    const r = await conferirEntregaDoCanal(admin, { session: sessao, rawBody: CORPO, headers: v1(CORPO), secret: SEGREDO_V1 });
    expect(r).toEqual({ valida: true, sombra: false });
    expect(filtros).toEqual([]);
  });

  it("v1 adulterada: recusada", async () => {
    const { admin } = banco(null);
    const r = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: `${CORPO} `,
      headers: v1(CORPO),
      secret: SEGREDO_V1,
    });
    expect(r.valida).toBe(false);
  });
});

describe("o candidato só arquiva", () => {
  it("v2 com principal v1: conferida pelo candidato da SESSÃO e marcada sombra", async () => {
    const { admin, filtros } = banco(CIFRADO_V2);
    const r = await conferirEntregaDoCanal(admin, { session: sessao, rawBody: CORPO, headers: v2(CORPO), secret: SEGREDO_V1 });
    expect(r).toEqual({ valida: true, sombra: true });
    expect(filtros[0]).toMatchObject({
      tabela: "channel_sessions",
      select: "zernio_webhook_candidato_secret_encrypted",
      organization_id: "org-1",
      id: "sess-1",
    });
  });

  it("o candidato que quem chama já tem (a instalação) dispensa a consulta", async () => {
    const { admin, filtros } = banco(null);
    const r = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: CORPO,
      headers: v2(CORPO),
      secret: SEGREDO_V1,
      segredoCandidato: SEGREDO_V2,
    });
    expect(r).toEqual({ valida: true, sombra: true });
    expect(filtros).toEqual([]);
  });

  it("`segredoCandidato: null` é 'sabidamente não há': recusa sem consultar", async () => {
    const { admin, filtros } = banco(CIFRADO_V2);
    const r = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: CORPO,
      headers: v2(CORPO),
      secret: SEGREDO_V1,
      segredoCandidato: null,
    });
    expect(r).toEqual({ valida: false, sombra: false });
    expect(filtros).toEqual([]);
  });

  it("v2 assinada com outra chave: recusada mesmo com candidato", async () => {
    const { admin } = banco(CIFRADO_V2);
    const r = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: CORPO,
      headers: v2(CORPO, Buffer.from("outra-chave-de-trinta-e-dois-byt")),
      secret: SEGREDO_V1,
    });
    expect(r.valida).toBe(false);
  });

  it("v2 sem candidato na sessão: recusada (o provedor tenta de novo)", async () => {
    const { admin } = banco(null);
    const r = await conferirEntregaDoCanal(admin, { session: sessao, rawBody: CORPO, headers: v2(CORPO), secret: SEGREDO_V1 });
    expect(r).toEqual({ valida: false, sombra: false });
  });

  it("banco fora na consulta do candidato: recusa, sem lançar", async () => {
    const { admin } = banco(CIFRADO_V2, { falha: true });
    await expect(
      conferirEntregaDoCanal(admin, { session: sessao, rawBody: CORPO, headers: v2(CORPO), secret: SEGREDO_V1 }),
    ).resolves.toEqual({ valida: false, sombra: false });
  });
});

describe("depois da promoção os papéis se invertem", () => {
  it("principal v2: a entrega v2 processa e a v1 (agora candidata) só arquiva", async () => {
    const { admin } = banco(null);
    const principal = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: CORPO,
      headers: v2(CORPO),
      secret: SEGREDO_V2,
      segredoCandidato: SEGREDO_V1,
    });
    expect(principal).toEqual({ valida: true, sombra: false });
    const antiga = await conferirEntregaDoCanal(admin, {
      session: sessao,
      rawBody: CORPO,
      headers: v1(CORPO),
      secret: SEGREDO_V2,
      segredoCandidato: SEGREDO_V1,
    });
    expect(antiga).toEqual({ valida: true, sombra: true });
  });
});

describe("os outros canais não têm candidato", () => {
  it("canal social (que divide a assinatura v1) confere como sempre, nunca sombra", async () => {
    const { admin, filtros } = banco(CIFRADO_V2);
    const social = { ...sessao, provider: "zernio_social" };
    const r = await conferirEntregaDoCanal(admin, { session: social, rawBody: CORPO, headers: v1(CORPO), secret: SEGREDO_V1 });
    expect(r).toEqual({ valida: true, sombra: false });
    expect(filtros).toEqual([]);
  });
});
