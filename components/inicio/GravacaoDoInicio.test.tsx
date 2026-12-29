import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const antes = { chave: process.env.POSTHOG_KEY, host: process.env.POSTHOG_HOST };
const CLIENTE = { support: null, is_platform_admin: false };

async function gravar(user: { support: unknown; is_platform_admin: boolean } = CLIENTE) {
  const { GravacaoDoInicio } = await import("./GravacaoDoInicio");
  return GravacaoDoInicio({ orgId: "org-1", user: user as never });
}

describe("quem é gravado nas telas de início", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    process.env.POSTHOG_KEY = "phc_abc123";
    process.env.POSTHOG_HOST = "";
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const [nome, valor] of [["POSTHOG_KEY", antes.chave], ["POSTHOG_HOST", antes.host]] as const) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });

  it("o cliente, com a chave pública e só o id da empresa", async () => {
    expect((await gravar())?.props).toEqual({ chave: "phc_abc123", endereco: "https://us.i.posthog.com", conta: "org-1" });
  });

  it("ninguém, enquanto a instalação não tem a chave", async () => {
    process.env.POSTHOG_KEY = "";
    expect(await gravar()).toBeNull();
  });

  it("nunca a nossa equipe: quem administra a plataforma e quem está em acompanhamento", async () => {
    expect(await gravar({ support: null, is_platform_admin: true })).toBeNull();
    expect(await gravar({ support: { organization_id: "org-1" }, is_platform_admin: false })).toBeNull();
  });

  it("a chave pessoal colada por engano não vai ao navegador: a gravação fica desligada", async () => {
    process.env.POSTHOG_KEY = "phx_segredo";
    expect(await gravar()).toBeNull();
  });
});
