/**
 * A troca de versão do webhook do provedor (`troca-de-versao.ts`), e o que
 * conecta, sincroniza e apaga depois dela (`webhook-da-instalacao.ts`,
 * `webhook-por-versao.ts`).
 *
 * Provedor dublado no `fetch`, com as DUAS APIs falando da mesma lista de
 * webhooks — como no provedor real, em que a lista da v2 mostra os da v1 com
 * `payloadVersion: 1`. O que este arquivo prova:
 *
 *   1. promover troca segredos e ids, DESLIGA o da v1 sem apagá-lo e acerta o
 *      filtro do novo principal pela v2;
 *   2. pedir de novo a mesma versão não desfaz nada (converge);
 *   3. voltar à v1 religa o da v1 ANTES de ele virar principal;
 *   4. uma troca que caiu entre os segredos e os ids se completa;
 *   5. com o principal na v2, a sincronização edita pela v2 e nunca toca o
 *      webhook da v1 guardado na mesma URL;
 *   6. reconectar um número com o segredo da v2 não religa o da v1, e um v2
 *      sumido no provedor renasce com o segredo novo devolvido a quem grava;
 *   7. a troca de um número troca as duas colunas e o id num update só.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ config: new Map<string, string>() }));

vi.mock("./credentials", () => ({ zernioBaseUrl: () => "https://zernio.test" }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/instalacao/config", () => ({
  valorDaInstalacao: async (chave: string) => ({
    valor: h.config.get(chave) ?? null,
    fonte: h.config.has(chave) ? "banco" : "ausente",
  }),
  gravarSeAusente: async (chave: string, valor: string) => {
    if (!h.config.has(chave)) h.config.set(chave, valor);
    return h.config.get(chave);
  },
  gravarPelaTela: async (chave: string, valor: string) => {
    h.config.set(chave, valor);
    return { ok: true };
  },
  voltarAoAmbiente: async (chave: string) => {
    h.config.delete(chave);
  },
}));
// O "cifrado" do dublê é o texto com um prefixo: dá para ler o que foi gravado.
vi.mock("@/lib/webhooks/secrets", () => ({
  decryptWebhookSecret: async (_db: unknown, v: string) => (v.startsWith("enc:") ? v.slice(4) : null),
  encryptWebhookSecret: async (_db: unknown, v: string) => `enc:${v}`,
}));

import { trocarVersaoDaInstalacao, trocarVersaoDaSessao, ErroDaTroca } from "./troca-de-versao";
import {
  CHAVE_DO_ID,
  CHAVE_DO_ID_CANDIDATO,
  CHAVE_DO_SEGREDO,
  CHAVE_DO_SEGREDO_CANDIDATO,
  sincronizarWebhookDaInstalacao,
} from "./webhook-da-instalacao";
import { garantirWebhookDoNumero } from "./webhook-por-versao";

interface Webhook {
  id: string;
  url: string;
  isActive: boolean;
  payloadVersion: 1 | 2;
  profileIds?: string[];
  accountIds?: string[];
}
interface Chamada {
  api: "v1" | "v2";
  metodo: string;
  caminho: string;
  corpo: Record<string, unknown> | undefined;
}

let webhooks: Webhook[] = [];
let chamadas: Chamada[] = [];

beforeEach(() => {
  h.config.clear();
  webhooks = [];
  chamadas = [];
  let criados = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      const api = u.pathname.startsWith("/v2/") ? "v2" : "v1";
      const caminho = u.pathname.replace(/^\/v[12]\//, "");
      const metodo = init.method ?? "GET";
      const corpo = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
      chamadas.push({ api, metodo, caminho, corpo });

      if (api === "v2") {
        if (metodo === "GET" && caminho === "webhooks") {
          return Response.json({ data: webhooks, pagination: { hasMore: false } });
        }
        const id = decodeURIComponent(caminho.replace(/^webhooks\//, ""));
        if (metodo === "PATCH") {
          const w = webhooks.find((x) => x.id === id);
          if (!w) return Response.json({ error: { code: "webhook_not_found" } }, { status: 404 });
          Object.assign(w, corpo);
          return Response.json(w);
        }
        if (metodo === "DELETE") {
          webhooks = webhooks.filter((x) => x.id !== id);
          return Response.json({ deleted: true });
        }
        if (metodo === "POST") {
          const novo: Webhook = {
            id: `v2-novo-${++criados}`,
            url: String(corpo?.url),
            isActive: true,
            payloadVersion: 2,
            ...(corpo?.profileIds ? { profileIds: corpo.profileIds as string[] } : {}),
            ...(corpo?.accountIds ? { accountIds: corpo.accountIds as string[] } : {}),
          };
          webhooks.push(novo);
          return Response.json({ ...novo, secret: `whsec_${Buffer.from(`novo-${criados}`).toString("base64")}` }, { status: 201 });
        }
      }
      // A v1: `webhooks/settings` com `_id`.
      if (metodo === "GET") {
        return Response.json({ webhooks: webhooks.map((w) => ({ ...w, _id: w.id })) });
      }
      if (metodo === "PUT") {
        const w = webhooks.find((x) => x.id === corpo?.webhookId);
        if (w) Object.assign(w, { ...corpo, webhookId: undefined });
        return Response.json({ success: true });
      }
      if (metodo === "DELETE") {
        const id = u.searchParams.get("webhookId");
        webhooks = webhooks.filter((x) => x.id !== id);
        return new Response(null, { status: 200 });
      }
      if (metodo === "POST") {
        const novo: Webhook = { id: `v1-novo-${++criados}`, url: String(corpo?.url), isActive: true, payloadVersion: 1 };
        webhooks.push(novo);
        return Response.json({ webhook: { _id: novo.id } });
      }
      return new Response("{}", { status: 500 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const URL_DA_INSTALACAO = "https://crm.exemplo.com/api/v1/webhooks/canal-da-instalacao";
const SEGREDO_V1 = "a".repeat(64);
const SEGREDO_V2 = `whsec_${Buffer.from("segredo-da-v2").toString("base64")}`;
const credencial = { apiKey: "k", baseUrl: "https://zernio.test" };
const escritas = () => chamadas.filter((c) => c.metodo !== "GET");

/** Banco dublado: as leituras de perfis devolvem sempre o mesmo conjunto. */
function bancoDePerfis(perfis: string[]) {
  const admin = {
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        not: () => q,
        neq: () => q,
        then: (resolve: (r: unknown) => void) =>
          resolve({ data: perfis.map((p, n) => ({ id: `s-${n}`, zernio_profile_id: p })), error: null }),
      };
      return q;
    },
  };
  return admin as never;
}

/** A instalação como a comparação a deixou: v1 principal, v2 candidato, os dois na mesma URL. */
function emComparacao() {
  h.config.set(CHAVE_DO_SEGREDO, SEGREDO_V1);
  h.config.set(CHAVE_DO_ID, "v1-inst");
  h.config.set(CHAVE_DO_SEGREDO_CANDIDATO, SEGREDO_V2);
  h.config.set(CHAVE_DO_ID_CANDIDATO, "v2-inst");
  webhooks = [
    { id: "v1-inst", url: URL_DA_INSTALACAO, isActive: true, payloadVersion: 1, profileIds: ["p1", "p2"] },
    // O candidato nasceu antes da conexão p2: o filtro dele está atrasado.
    { id: "v2-inst", url: URL_DA_INSTALACAO, isActive: true, payloadVersion: 2, profileIds: ["p1"] },
    // De outro sistema na mesma conta do provedor: nunca tocado.
    { id: "alheio", url: "https://outro.exemplo.com/hook", isActive: true, payloadVersion: 1 },
  ];
}

describe("trocarVersaoDaInstalacao", () => {
  it("⭐ promover: troca segredos e ids, DESLIGA o da v1 sem apagá-lo e acerta o filtro pela v2", async () => {
    emComparacao();
    const r = await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 2);

    expect(r).toEqual({ principal: { id: "v2-inst", versao: 2 }, anterior: { id: "v1-inst", desligado: true }, trocou: true });
    expect(h.config.get(CHAVE_DO_SEGREDO)).toBe(SEGREDO_V2);
    expect(h.config.get(CHAVE_DO_ID)).toBe("v2-inst");
    expect(h.config.get(CHAVE_DO_SEGREDO_CANDIDATO)).toBe(SEGREDO_V1);
    expect(h.config.get(CHAVE_DO_ID_CANDIDATO)).toBe("v1-inst");

    // Nada foi apagado nem criado, e nada passou pela v1.
    expect(escritas().filter((c) => c.metodo === "DELETE" || c.metodo === "POST")).toEqual([]);
    expect(escritas().filter((c) => c.api === "v1")).toEqual([]);
    expect(webhooks.find((w) => w.id === "v1-inst")).toMatchObject({ isActive: false });
    expect(webhooks.find((w) => w.id === "v2-inst")).toMatchObject({ isActive: true, profileIds: ["p1", "p2"] });
    expect(webhooks.find((w) => w.id === "alheio")).toMatchObject({ isActive: true });
  });

  it("pedir de novo a mesma versão não desfaz nada: converge sem trocar segredo", async () => {
    emComparacao();
    await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 2);
    chamadas = [];
    const r = await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 2);
    expect(r.trocou).toBe(false);
    expect(h.config.get(CHAVE_DO_SEGREDO)).toBe(SEGREDO_V2);
    expect(h.config.get(CHAVE_DO_ID)).toBe("v2-inst");
    expect(webhooks.find((w) => w.id === "v1-inst")).toMatchObject({ isActive: false });
  });

  it("voltar à v1: religa o da v1 ANTES de ele virar principal, e desliga o da v2", async () => {
    emComparacao();
    await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 2);
    chamadas = [];
    const r = await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 1);

    expect(r).toMatchObject({ principal: { id: "v1-inst", versao: 1 }, trocou: true });
    expect(h.config.get(CHAVE_DO_SEGREDO)).toBe(SEGREDO_V1);
    expect(h.config.get(CHAVE_DO_ID)).toBe("v1-inst");
    expect(h.config.get(CHAVE_DO_SEGREDO_CANDIDATO)).toBe(SEGREDO_V2);
    const religar = chamadas.findIndex((c) => c.metodo === "PATCH" && c.caminho === "webhooks/v1-inst");
    expect(religar).toBe(chamadas.findIndex((c) => c.metodo !== "GET"));
    expect(webhooks.find((w) => w.id === "v1-inst")).toMatchObject({ isActive: true });
    expect(webhooks.find((w) => w.id === "v2-inst")).toMatchObject({ isActive: false });
  });

  it("troca que caiu entre os segredos e os ids: pedir de novo completa os ids", async () => {
    emComparacao();
    // Segredos já trocados, ids ainda não.
    h.config.set(CHAVE_DO_SEGREDO, SEGREDO_V2);
    h.config.set(CHAVE_DO_SEGREDO_CANDIDATO, SEGREDO_V1);
    const r = await trocarVersaoDaInstalacao(bancoDePerfis(["p1", "p2"]), credencial, 2);
    expect(r.trocou).toBe(false);
    expect(h.config.get(CHAVE_DO_SEGREDO)).toBe(SEGREDO_V2);
    expect(h.config.get(CHAVE_DO_ID)).toBe("v2-inst");
    expect(h.config.get(CHAVE_DO_ID_CANDIDATO)).toBe("v1-inst");
  });

  it("sem candidato registrado, recusa sem tocar em nada", async () => {
    h.config.set(CHAVE_DO_SEGREDO, SEGREDO_V1);
    h.config.set(CHAVE_DO_ID, "v1-inst");
    await expect(trocarVersaoDaInstalacao(bancoDePerfis(["p1"]), credencial, 2)).rejects.toBeInstanceOf(ErroDaTroca);
    expect(escritas()).toEqual([]);
  });

  it("o webhook da versão pedida sumiu do provedor: recusa antes de trocar segredo", async () => {
    emComparacao();
    webhooks = webhooks.filter((w) => w.id !== "v2-inst");
    await expect(trocarVersaoDaInstalacao(bancoDePerfis(["p1"]), credencial, 2)).rejects.toThrow(
      "webhook_da_versao_pedida_nao_esta_no_provedor",
    );
    expect(h.config.get(CHAVE_DO_SEGREDO)).toBe(SEGREDO_V1);
  });
});

describe("sincronizarWebhookDaInstalacao com o principal na v2", () => {
  function promovida() {
    h.config.set(CHAVE_DO_SEGREDO, SEGREDO_V2);
    h.config.set(CHAVE_DO_ID, "v2-inst");
    h.config.set(CHAVE_DO_SEGREDO_CANDIDATO, SEGREDO_V1);
    h.config.set(CHAVE_DO_ID_CANDIDATO, "v1-inst");
    webhooks = [
      { id: "v1-inst", url: URL_DA_INSTALACAO, isActive: false, payloadVersion: 1, profileIds: ["p1"] },
      { id: "v2-inst", url: URL_DA_INSTALACAO, isActive: true, payloadVersion: 2, profileIds: ["p1"] },
    ];
  }

  it("⭐ conexão nova: edita o filtro pela v2 e não religa nem edita o da v1 na mesma URL", async () => {
    promovida();
    const id = await sincronizarWebhookDaInstalacao(bancoDePerfis(["p1", "p3"]), "k", {
      url: URL_DA_INSTALACAO,
      nome: "Marca · um clique",
    });
    expect(id).toBe("v2-inst");
    expect(escritas()).toEqual([
      {
        api: "v2",
        metodo: "PATCH",
        caminho: "webhooks/v2-inst",
        corpo: { profileIds: ["p1", "p3"], isActive: true, url: URL_DA_INSTALACAO },
      },
    ]);
    expect(webhooks.find((w) => w.id === "v1-inst")).toMatchObject({ isActive: false, profileIds: ["p1"] });
  });

  it("sem conexão ativa: desliga pela v2 e nunca manda lista vazia", async () => {
    promovida();
    expect(await sincronizarWebhookDaInstalacao(bancoDePerfis([]), "k", { nome: "" })).toBeNull();
    expect(escritas()).toEqual([
      { api: "v2", metodo: "PATCH", caminho: "webhooks/v2-inst", corpo: { isActive: false } },
    ]);
  });

  it("o principal da v2 sumiu no provedor: nasce outro, e o segredo novo é o que fica gravado", async () => {
    promovida();
    webhooks = webhooks.filter((w) => w.id !== "v2-inst");
    const id = await sincronizarWebhookDaInstalacao(bancoDePerfis(["p1"]), "k", {
      url: URL_DA_INSTALACAO,
      nome: "Marca · um clique",
    });
    expect(id).toBe("v2-novo-1");
    expect(h.config.get(CHAVE_DO_ID)).toBe("v2-novo-1");
    expect(h.config.get(CHAVE_DO_SEGREDO)).toMatch(/^whsec_/);
    expect(h.config.get(CHAVE_DO_SEGREDO)).not.toBe(SEGREDO_V2);
    expect(webhooks.find((w) => w.id === "v1-inst")).toMatchObject({ isActive: false });
  });
});

describe("garantirWebhookDoNumero", () => {
  const URL_DO_NUMERO = "https://crm.exemplo.com/api/v1/webhooks/channel/tok-1";
  const entrada = { url: URL_DO_NUMERO, accountId: "conta-1", nome: "CRM WhatsApp conta-1" };

  it("⭐ segredo da v2: edita o da v2 pela v2 e NÃO religa o da v1 guardado na mesma URL", async () => {
    webhooks = [
      { id: "v1-num", url: URL_DO_NUMERO, isActive: false, payloadVersion: 1 },
      { id: "v2-num", url: URL_DO_NUMERO, isActive: true, payloadVersion: 2 },
    ];
    const r = await garantirWebhookDoNumero("k", { ...entrada, segredo: SEGREDO_V2, segredoNovo: false });
    expect(r).toEqual({ id: "v2-num", segredoCriado: null });
    expect(escritas()).toEqual([
      { api: "v2", metodo: "PATCH", caminho: "webhooks/v2-num", corpo: { accountIds: ["conta-1"], isActive: true } },
    ]);
    expect(webhooks.find((w) => w.id === "v1-num")).toMatchObject({ isActive: false });
  });

  it("segredo da v2 e o webhook da v2 sumiu: nasce outro, e o segredo dele volta para ser gravado", async () => {
    webhooks = [{ id: "v1-num", url: URL_DO_NUMERO, isActive: false, payloadVersion: 1 }];
    const r = await garantirWebhookDoNumero("k", { ...entrada, segredo: SEGREDO_V2, segredoNovo: false });
    expect(r.id).toBe("v2-novo-1");
    expect(r.segredoCriado).toMatch(/^whsec_/);
    expect(webhooks.find((w) => w.id === "v1-num")).toMatchObject({ isActive: false });
  });

  it("CONTROLE: segredo da v1 segue o caminho de sempre, pela v1", async () => {
    webhooks = [{ id: "v1-num", url: URL_DO_NUMERO, isActive: true, payloadVersion: 1 }];
    const r = await garantirWebhookDoNumero("k", { ...entrada, segredo: SEGREDO_V1, segredoNovo: false });
    expect(r).toEqual({ id: "v1-num", segredoCriado: null });
    expect(escritas().every((c) => c.api === "v1")).toBe(true);
  });
});

describe("trocarVersaoDaSessao", () => {
  const TOKEN = "tok-mia";
  const URL_DO_NUMERO = `https://crm.exemplo.com/api/v1/webhooks/channel/${TOKEN}`;

  function bancoDaSessao(linha: Record<string, unknown>) {
    const updates: Array<{ valor: Record<string, unknown>; filtros: Record<string, unknown> }> = [];
    const admin = {
      from: () => {
        const filtros: Record<string, unknown> = {};
        let valor: Record<string, unknown> | null = null;
        const q = {
          select: () => q,
          update: (v: Record<string, unknown>) => ((valor = v), q),
          eq: (k: string, v: unknown) => ((filtros[k] = v), q),
          maybeSingle: async () => ({ data: linha, error: null }),
          then: (resolve: (r: unknown) => void) => {
            if (valor) updates.push({ valor, filtros: { ...filtros } });
            resolve({ data: null, error: null });
          },
        };
        return q;
      },
    };
    return { admin: admin as never, updates };
  }

  it("⭐ promover: as duas colunas trocam e o id vai para o da v2, num update só; o da v1 é desligado", async () => {
    webhooks = [
      // O da v1 foi colado à mão: o CRM nunca gravou o id dele.
      { id: "v1-mia", url: URL_DO_NUMERO, isActive: true, payloadVersion: 1 },
      { id: "v2-mia", url: URL_DO_NUMERO, isActive: true, payloadVersion: 2 },
      { id: "alheio", url: "https://outro.exemplo.com/channel/x", isActive: true, payloadVersion: 1 },
    ];
    const { admin, updates } = bancoDaSessao({
      webhook_secret_encrypted: `enc:${SEGREDO_V1}`,
      zernio_webhook_candidato_secret_encrypted: `enc:${SEGREDO_V2}`,
      webhook_path_token: TOKEN,
      zernio_webhook_id: null,
      zernio_account_id: "conta-mia",
    });
    const r = await trocarVersaoDaSessao(admin, credencial, { organizationId: "org-1", sessionId: "s-1", para: 2 });

    expect(r).toEqual({ principal: { id: "v2-mia", versao: 2 }, anterior: { id: "v1-mia", desligado: true }, trocou: true });
    expect(updates).toEqual([
      {
        valor: {
          zernio_webhook_id: "v2-mia",
          webhook_secret_encrypted: `enc:${SEGREDO_V2}`,
          zernio_webhook_candidato_secret_encrypted: `enc:${SEGREDO_V1}`,
        },
        filtros: { organization_id: "org-1", id: "s-1" },
      },
    ]);
    expect(webhooks.find((w) => w.id === "v1-mia")).toMatchObject({ isActive: false });
    expect(webhooks.find((w) => w.id === "alheio")).toMatchObject({ isActive: true });
    expect(escritas().filter((c) => c.metodo === "DELETE")).toEqual([]);
  });

  it("já na v2: não troca coluna nenhuma", async () => {
    webhooks = [
      { id: "v1-mia", url: URL_DO_NUMERO, isActive: false, payloadVersion: 1 },
      { id: "v2-mia", url: URL_DO_NUMERO, isActive: true, payloadVersion: 2 },
    ];
    const { admin, updates } = bancoDaSessao({
      webhook_secret_encrypted: `enc:${SEGREDO_V2}`,
      zernio_webhook_candidato_secret_encrypted: `enc:${SEGREDO_V1}`,
      webhook_path_token: TOKEN,
      zernio_webhook_id: "v2-mia",
      zernio_account_id: "conta-mia",
    });
    const r = await trocarVersaoDaSessao(admin, credencial, { organizationId: "org-1", sessionId: "s-1", para: 2 });
    expect(r.trocou).toBe(false);
    expect(updates).toEqual([]);
  });
});
