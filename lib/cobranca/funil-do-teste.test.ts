import { beforeEach, describe, expect, it, vi } from "vitest";

import { bancoFalso, valorDoFiltro, type Cadeia, type Resposta } from "@/tests/helpers/banco-falso-da-cobranca";

const { mover, gravar } = vi.hoisted(() => ({ mover: vi.fn(), gravar: vi.fn() }));
vi.mock("@/app/api/v1/leads/_handler", () => ({ moveLeadHandler: mover, updateLeadHandler: gravar }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { acompanharNoFunil, etapaDoPasso, passoDoTeste, type EtapaDoFunil } from "./funil-do-teste";
import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const AGORA = new Date("2026-12-24T18:00:00Z");
const em = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000);
const s = (p: Partial<SituacaoDoTeste> = {}): SituacaoDoTeste => ({
  organizationId: "o", status: "active", suspendedKind: null, estado: "trial", criadaEm: em(-2), trialAte: em(12), idioma: "es", fuso: "America/Asuncion",
  dono: { id: "u", email: "a@b.test" }, entrou: false, conectou: false, atendendo: false, falta: "Criar a senha e entrar", enviadas: {}, ...p,
});
const ETAPAS: EtapaDoFunil[] = [
  { id: "registrado", slug: "registrado", position: 1000, is_won: false, is_lost: false },
  { id: "entro", slug: "entro", position: 1500, is_won: false, is_lost: false },
  { id: "whats", slug: "whatsapp-conectado", position: 2000, is_won: false, is_lost: false },
  { id: "atendiendo", slug: "atendiendo", position: 2500, is_won: false, is_lost: false },
  { id: "vencer", slug: "por_vencer", position: 3000, is_won: false, is_lost: false },
  { id: "cliente", slug: "cliente", position: 4000, is_won: true, is_lost: false },
  { id: "perdido", slug: "no_siguio", position: 5000, is_won: false, is_lost: true },
];

describe("passoDoTeste", () => {
  it.each([
    [s(), null],
    [s({ entrou: true }), "entrou"],
    [s({ entrou: true, conectou: true }), "conectou"],
    [s({ entrou: true, conectou: true, atendendo: true }), "atendendo"],
    [s({ entrou: true, atendendo: true, trialAte: em(2) }), "acabando"],
    [s({ estado: "em_atraso", trialAte: em(-1) }), "acabando"],
    [s({ estado: "em_atraso", trialAte: em(-3), status: "suspended", suspendedKind: "cobranca" }), "nao_seguiu"],
    [s({ estado: "ativa" }), "cliente"],
    [s({ estado: "cancelada" }), "nao_seguiu"],
  ])("caso %#", (situacao, esperado) => expect(passoDoTeste(situacao, AGORA)).toBe(esperado));
});

describe("etapaDoPasso", () => {
  it("acha pelo slug, com hífen ou sublinhado", () => expect(etapaDoPasso("conectou", "registrado", ETAPAS)?.id).toBe("whats"));
  it("⭐ nunca volta: quem está adiante fica", () => {
    expect(etapaDoPasso("entrou", "atendiendo", ETAPAS)).toBeNull();
    expect(etapaDoPasso("conectou", "whats", ETAPAS)).toBeNull();
  });
  it("⭐ negócio ganho não se mexe; perdido só volta se a pessoa pagou", () => {
    expect(etapaDoPasso("nao_seguiu", "cliente", ETAPAS)).toBeNull();
    expect(etapaDoPasso("conectou", "perdido", ETAPAS)).toBeNull();
    expect(etapaDoPasso("cliente", "perdido", ETAPAS)?.id).toBe("cliente");
  });
  it("funil sem a etapa pula o passo", () => expect(etapaDoPasso("entrou", "registrado", ETAPAS.filter((e) => e.id !== "entro"))).toBeNull());
});

describe("acompanharNoFunil", () => {
  const CONTA = "33333333-3333-4333-8333-333333333333";
  let negocios: unknown[];
  let campos: { key: string }[];
  const responder = (c: Cadeia): Resposta => {
    if (c.tabela === "crm_pipelines") return { data: { organization_id: "vendedora", settings: { fields: campos }, organizations: { locale: "es" } } };
    if (c.tabela === "crm_stages") return { data: ETAPAS };
    expect(valorDoFiltro(c, "eq", "organization_id")).toBe("vendedora");
    expect(valorDoFiltro(c, "eq", "pipeline_id")).toBe("funil");
    return { data: negocios };
  };
  const rodar = (ler: (id: string) => Promise<SituacaoDoTeste | null>) => acompanharNoFunil(bancoFalso(responder, () => ({ data: null })).cliente as never, "funil", ler, AGORA);

  beforeEach(() => {
    vi.clearAllMocks();
    campos = [];
    negocios = [{ id: "n1", stage_id: "registrado", custom_fields: { cuenta_id: CONTA } }];
  });

  it("move o negócio, na empresa do funil, como sistema", async () => {
    expect(await rodar(async () => s({ entrou: true }))).toEqual({ movidos: 1, falhas: 0 });
    expect(mover).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organization_id: "vendedora", actor: { type: "webhook_source", id: "teste-gratis" } }), "n1", { to_stage_id: "entro" });
  });

  it("perda leva o motivo que o banco exige", async () => {
    await rodar(async () => s({ estado: "cancelada" }));
    expect(mover.mock.calls[0]![3]).toEqual({ to_stage_id: "perdido", lost_reason: "no_response" });
  });

  it("negócio sem conta, com lixo no campo ou de empresa ilegível: não mexe", async () => {
    negocios.push({ id: "n2", stage_id: "registrado", custom_fields: null }, { id: "n3", stage_id: "registrado", custom_fields: { cuenta_id: "x" } });
    const ler = vi.fn(async () => null);
    expect(await rodar(ler)).toEqual({ movidos: 0, falhas: 0 });
    expect(ler).toHaveBeenCalledTimes(1);
    expect(mover).not.toHaveBeenCalled();
  });

  it("⭐ um negócio que falha não segura os outros", async () => {
    negocios.push({ id: "n2", stage_id: "registrado", custom_fields: { conta_id: CONTA } });
    mover.mockRejectedValueOnce(new Error("campos obrigatórios"));
    expect(await rodar(async () => s({ entrou: true }))).toEqual({ movidos: 1, falhas: 1 });
  });

  it("⭐ grava o passo que falta, no idioma de quem vende, só no campo que o funil declara", async () => {
    await rodar(async () => s({ falta: "Conectar o WhatsApp" }));
    expect(gravar).not.toHaveBeenCalled();
    campos = [{ key: "rubro" }, { key: "paso_que_falta" }];
    await rodar(async () => s({ falta: "Conectar o WhatsApp" }));
    expect(gravar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organization_id: "vendedora" }), "n1", { custom_fields: { paso_que_falta: "Conectar el WhatsApp" } });
  });

  it("não regrava o que já está lá, e quem já atende também fica dito", async () => {
    campos = [{ key: "paso_que_falta" }];
    negocios = [{ id: "n1", stage_id: "registrado", custom_fields: { cuenta_id: CONTA, paso_que_falta: "Conectar el WhatsApp" } }];
    await rodar(async () => s({ falta: "Conectar o WhatsApp" }));
    expect(gravar).not.toHaveBeenCalled();
    await rodar(async () => s({ falta: null }));
    expect(gravar.mock.calls[0]![3]).toEqual({ custom_fields: { paso_que_falta: "Ya atiende clientes" } });
  });
});
