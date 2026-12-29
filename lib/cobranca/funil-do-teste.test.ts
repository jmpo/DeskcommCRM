import { beforeEach, describe, expect, it, vi } from "vitest";

import { bancoFalso, valorDoFiltro, type Cadeia, type Resposta } from "@/tests/helpers/banco-falso-da-cobranca";

const { mover, gravar, config } = vi.hoisted(() => ({ mover: vi.fn(), gravar: vi.fn(), config: vi.fn() }));
vi.mock("./configuracao", () => ({ recuperacaoDoTeste: config }));
vi.mock("@/app/api/v1/leads/_handler", () => ({ moveLeadHandler: mover, updateLeadHandler: gravar }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { acompanharNoFunil, contasCaladas, contasQueDesistiram, conversaDasContas, etapaDoPasso, formularioDoTeste, passoDoTeste, type EtapaDoFunil } from "./funil-do-teste";
import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const AGORA = new Date("2026-12-24T18:00:00Z");
const em = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000);
const s = (p: Partial<SituacaoDoTeste> = {}): SituacaoDoTeste => ({
  organizationId: "o", status: "active", suspendedKind: null, suspensaEm: null, ultimoAcesso: null, estado: "trial", criadaEm: em(-2), trialAte: em(12), idioma: "es", fuso: "America/Asuncion",
  dono: { id: "u", email: "a@b.test" }, nome: null, entrou: false, conectou: false, atendendo: false, falta: "Entrar na conta", senhaPendente: true, enviadas: {}, ...p,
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
    config.mockResolvedValue({ funilId: "funil", exclusao: false });
  });

  it("move o negócio, na empresa do funil, como sistema", async () => {
    expect(await rodar(async () => s({ entrou: true }))).toEqual({ movidos: 1, falhas: 0 });
    expect(mover).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ organization_id: "vendedora", actor: { type: "webhook_source", id: "teste-gratis" } }), "n1", { to_stage_id: "entro" });
  });

  it("⭐ quem desistiu: só o negócio perdido, na empresa e no funil do teste", async () => {
    let status: unknown;
    const banco = bancoFalso((c) => {
      if (c.tabela === "crm_leads") status = valorDoFiltro(c, "in", "status");
      return responder(c);
    }, () => ({ data: null }));
    negocios.push({ id: "n2", stage_id: "perdido", custom_fields: null });
    expect(await contasQueDesistiram(banco.cliente as never, "funil", AGORA)).toEqual(new Set([CONTA]));
    expect(status).toEqual(["lost"]);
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

  it("⭐ a data do teste e o dia em que ganhou mais dias, quando o funil os declara", async () => {
    campos = [{ key: "prueba_hasta" }, { key: "prueba_ampliada_em" }];
    await rodar(async () => s());
    expect(gravar.mock.calls[0]![3]).toEqual({ custom_fields: { prueba_hasta: "5 de enero" } });
    gravar.mockClear();
    negocios = [{ id: "n1", stage_id: "registrado", custom_fields: { cuenta_id: CONTA, prueba_hasta: "5 de enero" } }];
    await rodar(async () => s({ trialAte: em(19), enviadas: { mais_dias: AGORA.toISOString() } }));
    expect(gravar.mock.calls[0]![3]).toEqual({ custom_fields: { prueba_hasta: "12 de enero", prueba_ampliada_em: "2026-12-24" } });
  });

  it("⭐ o dia em que a conta sai, só com a exclusão ligada", async () => {
    campos = [{ key: "cuenta_se_borra_el" }, { key: "cuenta_existe_hasta" }];
    const parada = () => s({ estado: "em_atraso", status: "suspended", suspendedKind: "cobranca", suspensaEm: em(-10) });
    await rodar(async () => parada());
    expect(gravar).not.toHaveBeenCalled();
    config.mockResolvedValue({ funilId: "funil", exclusao: true });
    await rodar(async () => parada());
    expect(gravar.mock.calls[0]![3]).toEqual({ custom_fields: { cuenta_se_borra_el: "2027-01-13", cuenta_existe_hasta: "13 de enero" } });
  });

  it("⭐ pedir silêncio não é o mesmo que a conta ter vencido", async () => {
    const de = (n: number) => `33333333-3333-4333-8333-33333333333${n}`;
    const perdido = (n: number, p: object) => ({ custom_fields: { cuenta_id: de(n) }, status: "lost", lost_reason: "no_response", contacts: { is_blocked: false, tags: ["prueba-global"] }, ...p });
    negocios = [
      perdido(1, {}),
      perdido(2, { lost_reason: "requested_by_customer" }),
      perdido(3, { contacts: { is_blocked: false, tags: ["prueba-global", "no-escribir"] } }),
      perdido(4, { contacts: { is_blocked: true, tags: null } }),
      perdido(5, { status: "open", lost_reason: null, contacts: { is_blocked: false, tags: [], conversations: [{ last_inbound_at: em(-3).toISOString() }, { last_inbound_at: null }, { last_inbound_at: em(-9).toISOString() }] } }),
    ];
    const banco = bancoFalso(responder).cliente as never;
    expect(await conversaDasContas(banco, "funil", AGORA)).toEqual({ caladas: new Set([de(2), de(3), de(4)]), escreveuEm: new Map([[de(5), em(-3)]]) });
    expect(await contasCaladas(banco, AGORA)).toEqual(new Set([de(2), de(3), de(4)]));
    config.mockRejectedValue(new Error("fora"));
    expect(await contasCaladas(banco, AGORA)).toEqual(new Set());
  });

  it("quem pagou não ganha data de teste nova", async () => {
    campos = [{ key: "prueba_hasta" }];
    await rodar(async () => s({ estado: "ativa" }));
    expect(gravar).not.toHaveBeenCalled();
  });
});

describe("formularioDoTeste", () => {
  const CONTA = "33333333-3333-4333-8333-333333333333";
  const ler = (negocio: unknown) => {
    const banco = bancoFalso((c: Cadeia): Resposta =>
      c.tabela === "crm_pipelines"
        ? { data: { organization_id: "vendedora", settings: { fields: [{ key: "rubro", label: "Rubro" }, { key: "volumen", label: "Mensajes por día" }, { key: "paso_que_falta", label: "Paso que le falta" }] } } }
        : { data: negocio ? [negocio] : [] },
    );
    return formularioDoTeste(banco.cliente as never, CONTA).then((dados) => ({ dados, banco }));
  };
  beforeEach(() => config.mockResolvedValue({ funilId: "funil" }));

  it("⭐ só os campos que o funil declara, com o rótulo dele; os internos ficam de fora", async () => {
    const { dados, banco } = await ler({ custom_fields: { rubro: "Restaurante", volumen: "", cuenta_id: CONTA, meta_fbp: "fb.1", paso_que_falta: "x" }, contacts: { phone_number: "+595974000111" } });
    expect(dados).toEqual([{ rotulo: "WhatsApp", valor: "+595974000111", traduzir: false }, { rotulo: "Rubro", valor: "Restaurante", traduzir: false }]);
    const doNegocio = banco.cadeias.find((c) => c.tabela === "crm_leads")!;
    expect(valorDoFiltro(doNegocio, "eq", "organization_id")).toBe("vendedora");
    expect(valorDoFiltro(doNegocio, "eq", "pipeline_id")).toBe("funil");
  });

  it("empresa que não veio do site, ou instalação sem o funil: nada, e não é erro", async () => {
    expect((await ler(null)).dados).toEqual([]);
    config.mockResolvedValue({ funilId: null });
    const { dados, banco } = await ler(null);
    expect(dados).toEqual([]);
    expect(banco.cadeias).toHaveLength(0);
  });
});
