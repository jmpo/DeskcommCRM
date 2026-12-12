/**
 * `resolverEntradaDaInstalacao` — de quem é um evento que chegou pelo webhook
 * ÚNICO da instalação.
 *
 * O que este arquivo prova, com banco e segredo dublados:
 *   1. sem webhook registrado, a entrada não existe (404); assinatura que não
 *      confere é recusada ANTES de qualquer leitura do banco — o corpo não
 *      escolhe nada sem ela;
 *   2. evento com conta: a sessão de um clique ATIVA daquela conta, nunca uma de
 *      chave própria nem arquivada (filtros conferidos);
 *   3. conta desconhecida e conta em duas sessões: descartadas, sem escolher;
 *   4. evento de número sem conta: a sessão daquele número; número de ninguém,
 *      descartado; o `webhook.test` do painel, descartado.
 */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ segredo: vi.fn(), candidato: vi.fn() }));
vi.mock("./zernio/webhook-da-instalacao", () => ({
  segredoDoWebhookDaInstalacao: h.segredo,
  segredoCandidatoDaInstalacao: h.candidato,
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { resolverEntradaDaInstalacao } from "./entrada-da-instalacao";

const SEGREDO = "segredo-da-instalacao-de-teste-0123456789";
const CONTA = "b".repeat(24);

function assinado(evento: Record<string, unknown>, segredo = SEGREDO) {
  const corpo = JSON.stringify(evento);
  const headers = new Headers({
    "x-zernio-signature": createHmac("sha256", segredo).update(corpo, "utf8").digest("hex"),
  });
  return { corpo, headers };
}

function banco(linhas: Record<string, unknown>[]) {
  const consultas: Array<Record<string, unknown>> = [];
  const admin = {
    from: (tabela: string) => {
      const f: Record<string, unknown> = { tabela };
      consultas.push(f);
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((f[k] = v), q),
        is: (k: string, v: unknown) => ((f[`is:${k}`] = v), q),
        limit: (n: number) => ((f.limit = n), q),
        then: (resolve: (r: unknown) => void) => resolve({ data: linhas, error: null }),
      };
      return q;
    },
  };
  return { admin: admin as never, consultas };
}

const sessao = (id: string, telefone: string | null = "+5511987650001") => ({
  id,
  organization_id: `org-${id}`,
  provider: "zernio",
  display_name: "Loja",
  phone_number: telefone,
  archived_at: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.segredo.mockResolvedValue(SEGREDO);
  h.candidato.mockResolvedValue(null);
});

// O candidato é o webhook da API v2: segredo `whsec_` + base64 da chave, e a
// assinatura Standard Webhooks sobre `{id}.{carimbo}.{corpo}`.
const CHAVE_V2 = Buffer.from("chave-do-candidato-v2-de-32-byte");
const SEGREDO_V2 = `whsec_${CHAVE_V2.toString("base64")}`;

function assinadoV2(evento: Record<string, unknown>, chave = CHAVE_V2) {
  const corpo = JSON.stringify(evento);
  const carimbo = String(Math.floor(Date.now() / 1000));
  const assinatura = createHmac("sha256", chave).update(`evt_1.${carimbo}.${corpo}`).digest("base64");
  const headers = new Headers({
    "webhook-id": "evt_1",
    "webhook-timestamp": carimbo,
    "webhook-signature": `v1,${assinatura}`,
  });
  return { corpo, headers };
}

const mensagemV2 = {
  id: "evt_1",
  type: "message.received",
  apiVersion: 2,
  createdAt: "2026-12-12T03:00:00.000Z",
  data: { object: { id: "wamid.1", conversationId: "c", accountId: CONTA, platform: "whatsapp", direction: "incoming" } },
};

describe("troca para a API v2: o webhook candidato", () => {
  it("entrega da v2 assinada pelo candidato: a sessão da conta do objeto, com os DOIS segredos", async () => {
    h.candidato.mockResolvedValue(SEGREDO_V2);
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinadoV2(mensagemV2);
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "sessao",
      sessao: sessao("a"),
      secret: SEGREDO,
      segredoCandidato: SEGREDO_V2,
    });
    // A conta saiu de `data.object.accountId` — traduzida, não lida às cegas.
    expect(consultas[0]).toMatchObject({ zernio_account_id: CONTA });
  });

  it("entrega da v2 sem candidato registrado: 401, sem ler o banco", async () => {
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinadoV2(mensagemV2);
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toMatchObject({
      tipo: "recusa",
      status: 401,
    });
    expect(consultas).toEqual([]);
  });

  it("o segredo da v1 nunca confere uma entrega da v2, nem o da v2 uma da v1", async () => {
    h.candidato.mockResolvedValue(SEGREDO_V2);
    const { admin } = banco([sessao("a")]);
    // v2 assinada com bytes que não são os do candidato.
    const v2Falsa = assinadoV2(mensagemV2, Buffer.from(SEGREDO));
    expect(await resolverEntradaDaInstalacao(admin, v2Falsa.corpo, v2Falsa.headers)).toMatchObject({
      status: 401,
    });
    // v1 assinada com o TEXTO do segredo da v2.
    const v1Falsa = assinado({ event: "message.received", account: { id: CONTA } }, SEGREDO_V2);
    expect(await resolverEntradaDaInstalacao(admin, v1Falsa.corpo, v1Falsa.headers)).toMatchObject({
      status: 401,
    });
  });

  it("só o candidato registrado (sem a v1): a entrada existe e confere a v2", async () => {
    h.segredo.mockResolvedValue(null);
    h.candidato.mockResolvedValue(SEGREDO_V2);
    const { admin } = banco([sessao("a")]);
    const { corpo, headers } = assinadoV2(mensagemV2);
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toMatchObject({
      tipo: "sessao",
      secret: null,
      segredoCandidato: SEGREDO_V2,
    });
  });
});

describe("autenticação", () => {
  it("sem webhook registrado na instalação: 404, sem ler o banco", async () => {
    h.segredo.mockResolvedValue(null);
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinado({ event: "message.received", account: { id: CONTA } });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "recusa",
      status: 404,
      motivo: "sem_webhook_da_instalacao",
    });
    expect(consultas).toEqual([]);
  });

  it("assinatura com outro segredo: 401, sem ler o banco", async () => {
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinado(
      { event: "message.received", account: { id: CONTA } },
      "outro-segredo-qualquer-123456",
    );
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toMatchObject({
      tipo: "recusa",
      status: 401,
    });
    expect(consultas).toEqual([]);
  });
});

describe("roteamento", () => {
  it("evento com conta: a sessão de um clique ATIVA daquela conta", async () => {
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinado({ event: "message.received", account: { id: CONTA } });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "sessao",
      sessao: sessao("a"),
      secret: SEGREDO,
      segredoCandidato: null,
    });
    expect(consultas[0]).toMatchObject({
      tabela: "channel_sessions",
      provider: "zernio",
      zernio_credencial_da_instalacao: true,
      "is:archived_at": null,
      zernio_account_id: CONTA,
      limit: 2,
    });
  });

  it("conta que nenhuma conexão de um clique tem: descartada", async () => {
    const { admin } = banco([]);
    const { corpo, headers } = assinado({ event: "message.received", account: { id: CONTA } });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "ignorar",
      motivo: "conta_desconhecida",
    });
  });

  it("conta em duas sessões ativas: descartada, sem escolher uma", async () => {
    const { admin } = banco([sessao("a"), sessao("b")]);
    const { corpo, headers } = assinado({ event: "message.received", account: { id: CONTA } });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "ignorar",
      motivo: "conta_em_mais_de_uma_sessao",
    });
  });

  it("evento de número sem conta: a sessão daquele número", async () => {
    const { admin, consultas } = banco([
      sessao("a", "+5511987650001"),
      sessao("b", "+5511987650002"),
    ]);
    const { corpo, headers } = assinado({
      event: "whatsapp.number.suspended",
      number: { phoneNumber: "5511987650002" },
    });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toMatchObject({
      tipo: "sessao",
      sessao: { id: "b" },
    });
    expect(consultas[0]).not.toHaveProperty("zernio_account_id");
  });

  it("número que não é de nenhuma conexão: descartado", async () => {
    const { admin } = banco([sessao("a", "+5511987650001")]);
    const { corpo, headers } = assinado({
      event: "whatsapp.number.suspended",
      number: { phoneNumber: "+5511987659999" },
    });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "ignorar",
      motivo: "numero_desconhecido",
    });
  });

  it("o teste do painel do provedor (sem conta nem número): descartado com 200", async () => {
    const { admin, consultas } = banco([sessao("a")]);
    const { corpo, headers } = assinado({ event: "webhook.test", message: "test" });
    expect(await resolverEntradaDaInstalacao(admin, corpo, headers)).toEqual({
      tipo: "ignorar",
      motivo: "evento_sem_conta",
    });
    expect(consultas).toEqual([]);
  });
});
