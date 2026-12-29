import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const instalacao = vi.hoisted(() => ({ POSTHOG_KEY: "", POSTHOG_HOST: "https://us.i.posthog.com" }));
vi.mock("@/lib/env", async (original) => {
  const { env } = await original<{ env: object }>();
  return { env: new Proxy(env, { get: (alvo, nome) => (nome in instalacao ? instalacao[nome as "POSTHOG_KEY"] : Reflect.get(alvo, nome)) }) };
});
const h = vi.hoisted(() => ({ exigir: vi.fn(), fatos: vi.fn(), getUserById: vi.fn(), auditar: vi.fn(), formulario: vi.fn() }));
vi.mock("@/lib/cobranca/funil-do-teste", () => ({ formularioDoTeste: h.formulario }));
vi.mock("@/lib/onboarding/quadro-do-passo", () => ({ carregarQuadroAtual: async () => ({ pipelineId: "p", nome: "Ventas", colunas: ["Nuevo"] }) }));
vi.mock("@/lib/auth/requirePlatformAdmin", async (original) => ({ ...(await original<object>()), requirePlatformAdmin: h.exigir }));
vi.mock("@/lib/onboarding/contexto", () => ({ contextoDoWizard: async () => ({ lojaLigada: false, curto: true }) }));
vi.mock("@/lib/onboarding/guia-de-inicio", () => ({ lerFatosDaGuia: h.fatos }));
vi.mock("@/lib/audit", () => ({ audit: h.auditar }));
let org: Record<string, unknown> | null;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: h.getUserById } },
    from: (tabela: string) => {
      const c = { select: () => c, eq: () => c, maybeSingle: async () => ({ data: tabela === "organizations" ? org : { name: "Sofía", system_prompt: "Atiendes a los clientes de Mela" }, error: null }) };
      return c;
    },
  }),
}));

import { GET } from "./route";

const ID = "22222222-2222-4222-8222-222222222222";
const chamar = (id = ID) => GET(new NextRequest(`http://x/api/v1/admin/tenants/${id}/inicio`), { params: Promise.resolve({ id }) });

describe("GET /api/v1/admin/tenants/[id]/inicio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    org = {
      id: ID, created_by: "u", onboarded_at: null,
      onboarding_state: { welcome: { accepted_at: "x", timezone: "America/Bogota", display_name: "Mela", o_que_faz: "Trabajo" }, ai: { agent_id: "a", prompt_template: "ecommerce_friendly" }, teste: { skipped: true } },
    };
    h.exigir.mockResolvedValue({ user: { id: "admin" } });
    h.formulario.mockResolvedValue([{ rotulo: "Rubro", valor: "Tienda", traduzir: false }]);
    h.fatos.mockResolvedValue({ canais: [], agentePublicado: false });
    h.getUserById.mockResolvedValue({ data: { user: { id: "u", email: "ana@loja.test", user_metadata: { full_name: "Ana" }, last_sign_in_at: "2026-12-25T21:00:00Z", app_metadata: {} } }, error: null });
  });

  it("⭐ diz o passo, o que foi pulado e o que a pessoa escreveu", async () => {
    const { data } = await (await chamar()).json();
    expect(data.falta).toBe("Conectar o WhatsApp");
    expect(data.ultimo_acesso).toBe("2026-12-25T21:00:00Z");
    expect(data.passos.map((p: { estado: string }) => p.estado)).toEqual(["feito", "feito", "pulado", "falta", "falta"]);
    const dados = (passo: number) => data.passos[passo].dados.map((d: { rotulo: string; valor: string }) => `${d.rotulo}: ${d.valor}`);
    expect(dados(0)).toEqual(["Nome: Ana", "E-mail: ana@loja.test", "Rubro: Tienda", "Senha: Já criada"]);
    expect(dados(1)).toContain("O que faz: Trabajo");
    expect(dados(2)).toContain("Instruções: Atiendes a los clientes de Mela");
    expect(data.passos.slice(3).map((p: { rotulo: string }) => p.rotulo)).toEqual(["Conectar o WhatsApp", "Ligar o atendente"]);
    expect(h.auditar).toHaveBeenCalledWith(expect.objectContaining({ organizationId: ID, actorUserId: "admin", bypassedRls: true }));
  });

  it("leva às gravações quando a instalação grava, e não oferece um link morto quando não", async () => {
    expect((await (await chamar()).json()).data.gravacoes).toBeNull();
    instalacao.POSTHOG_KEY = "phc_abc123";
    expect((await (await chamar()).json()).data.gravacoes).toBe(`https://us.posthog.com/person/${ID}`);
    instalacao.POSTHOG_KEY = "";
  });

  it("⭐ nunca abriu o link: falta entrar", async () => {
    h.getUserById.mockResolvedValue({ data: { user: { id: "u", last_sign_in_at: null, app_metadata: { senha_pendente: true } } }, error: null });
    expect((await (await chamar()).json()).data.falta).toBe("Entrar na conta");
  });

  it("⭐ entrou sem criar a senha: já entrou, e a ficha diz que a senha falta", async () => {
    h.getUserById.mockResolvedValue({ data: { user: { id: "u", last_sign_in_at: "2026-12-25T21:00:00Z", app_metadata: { senha_pendente: true } } }, error: null });
    const { data } = await (await chamar()).json();
    expect(data.falta).toBe("Conectar o WhatsApp");
    expect(data.passos[0]).toMatchObject({ estado: "feito", dados: expect.arrayContaining([expect.objectContaining({ rotulo: "Senha", valor: "Ainda não criou" })]) });
  });

  it("⭐ sem conseguir ler os fatos, não afirma nada", async () => {
    h.fatos.mockResolvedValue(null);
    expect((await chamar()).status).toBe(500);
  });

  it("⭐ só quem administra a instalação lê", async () => {
    h.exigir.mockRejectedValue(new Error("não é admin da plataforma"));
    expect((await chamar()).status).toBe(403);
    expect(h.fatos).not.toHaveBeenCalled();
  });

  it("empresa que não existe, ou id torto: 404", async () => {
    org = null;
    expect((await chamar()).status).toBe(404);
    expect((await chamar("x")).status).toBe(404);
  });
});
