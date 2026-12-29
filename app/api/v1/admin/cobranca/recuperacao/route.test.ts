import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ escrita: vi.fn(), ligada: true, gravar: vi.fn(), apagar: vi.fn(), audit: vi.fn(), funis: vi.fn(), atual: vi.fn() }));
vi.mock("@/lib/auth/requirePlatformAdmin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/requirePlatformAdmin")>()),
  requirePlatformAdminEscrita: h.escrita,
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => h.ligada }));
vi.mock("@/lib/instalacao/config", () => ({ gravarPelaTela: h.gravar, voltarAoAmbiente: h.apagar }));
vi.mock("@/lib/cobranca/configuracao", () => ({ recuperacaoDoTeste: h.atual }));
vi.mock("@/lib/cobranca/funis-de-quem-administra", () => ({ funisDeQuemAdministra: h.funis }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));

import { EscritaDePlatformAdminNegada } from "@/lib/auth/requirePlatformAdmin";

import { PATCH } from "./route";

const MEU = "11111111-1111-4111-8111-111111111111";
const DE_CLIENTE = "22222222-2222-4222-8222-222222222222";
const salvar = (corpo: Record<string, unknown>) =>
  PATCH(new NextRequest("http://localhost/api/v1/admin/cobranca/recuperacao", { method: "PATCH", body: JSON.stringify({ whatsapp: "", dias_extras: 0, exclusao: false, ...corpo }), headers: { "content-type": "application/json" } }));

beforeEach(() => {
  vi.clearAllMocks();
  h.ligada = true;
  h.escrita.mockResolvedValue({ user: { id: "dono" }, platformAdmin: { scope: "full" } });
  h.gravar.mockResolvedValue({ ok: true });
  h.apagar.mockResolvedValue({ ok: true });
  h.funis.mockResolvedValue([{ id: MEU, nome: "Testes", empresa: "Minha" }]);
  h.atual.mockResolvedValue({ emails: false, funilId: null });
});

describe("recuperação do teste grátis", () => {
  it("grava as chaves e audita de onde para onde", async () => {
    const res = await salvar({ emails: true, funil_id: MEU, dias_extras: 7, exclusao: true });
    expect((await res.json()).data).toEqual({ emails: true, funil_id: MEU, whatsapp: null, dias_extras: 7, exclusao: true });
    expect(h.gravar).toHaveBeenCalledWith("TESTE_GRATIS_EXCLUSAO", "ligado", { ehSegredo: false, ator: "dono" });
    expect(h.gravar).toHaveBeenCalledWith("TESTE_GRATIS_DIAS_EXTRAS", "7", { ehSegredo: false, ator: "dono" });
    expect(h.gravar).toHaveBeenCalledWith("TESTE_GRATIS_EMAILS", "ligado", { ehSegredo: false, ator: "dono" });
    expect(h.gravar).toHaveBeenCalledWith("TESTE_GRATIS_FUNIL", MEU, { ehSegredo: false, ator: "dono" });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.recuperacao_salva" }));
  });

  it("⭐ funil de uma empresa que a pessoa não administra: 422, nada gravado", async () => {
    expect((await salvar({ emails: true, funil_id: DE_CLIENTE })).status).toBe(422);
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("o funil que já estava salvo continua valendo para outro administrador", async () => {
    h.atual.mockResolvedValue({ emails: false, funilId: DE_CLIENTE });
    expect((await salvar({ emails: true, funil_id: DE_CLIENTE })).status).toBe(200);
  });

  it("sem funil: apaga a chave", async () => {
    expect((await salvar({ emails: false, funil_id: null })).status).toBe(200);
    expect(h.apagar).toHaveBeenCalledWith("TESTE_GRATIS_FUNIL");
    expect(h.gravar).toHaveBeenCalledWith("TESTE_GRATIS_EMAILS", "desligado", expect.anything());
  });

  it("o WhatsApp de ajuda: guarda só os dígitos; número que não abre conversa é recusado sem gravar nada", async () => {
    expect((await salvar({ emails: false, funil_id: null, whatsapp: "+595 974 000 111" })).status).toBe(200);
    expect(h.gravar).toHaveBeenCalledWith("AJUDA_WHATSAPP", "595974000111", { ehSegredo: false, ator: "dono" });
    h.gravar.mockClear();
    expect((await salvar({ emails: false, funil_id: null, whatsapp: "0974" })).status).toBe(422);
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it.each([-1, 31, 1.5])("%s dias a mais não existe: 422, nada gravado", async (dias) => {
    expect((await salvar({ emails: true, funil_id: null, dias_extras: dias })).status).toBe(422);
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("só leitura: 403; cobrança desligada: 404", async () => {
    h.escrita.mockRejectedValueOnce(new EscritaDePlatformAdminNegada("forbidden_scope", "somente leitura"));
    expect((await salvar({ emails: true, funil_id: null })).status).toBe(403);
    h.ligada = false;
    expect((await salvar({ emails: true, funil_id: null })).status).toBe(404);
    expect(h.gravar).not.toHaveBeenCalled();
  });
});
