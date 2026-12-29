import { beforeEach, describe, expect, it, vi } from "vitest";

import { bancoFalso, valorDoFiltro } from "@/tests/helpers/banco-falso-da-cobranca";

const h = vi.hoisted(() => ({ config: vi.fn(), silencio: vi.fn(), ler: vi.fn(), avisar: vi.fn(), excluir: vi.fn() }));
vi.mock("./configuracao", () => ({ recuperacaoDoTeste: h.config }));
vi.mock("./funil-do-teste", () => ({ conversaDasContas: h.silencio }));
vi.mock("./recuperacao-do-teste", () => ({ lerSituacaoDoTeste: h.ler, avisarQueVaiApagar: h.avisar }));
vi.mock("@/lib/tenants/exclusao", () => ({ excluirOrganizacao: h.excluir, ExclusaoInterrompida: class ExclusaoInterrompida extends Error {} }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { ExclusaoInterrompida } from "@/lib/tenants/exclusao";

import { limparTestesAbandonados } from "./limpeza-do-teste";

const AGORA = new Date("2027-02-20T15:00:00Z");
const em = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000);
const parada = (dias: number, avisadaHa?: number) => ({
  status: "suspended", suspendedKind: "cobranca", suspensaEm: em(-dias), ultimoAcesso: null, enviadas: avisadaHa === undefined ? {} : { apagar: em(-avisadaHa).toISOString() },
});
let contas: Record<string, ReturnType<typeof parada>>;
let banco: ReturnType<typeof bancoFalso>;
const rodar = () => limparTestesAbandonados(banco.cliente as never, AGORA);

beforeEach(() => {
  vi.clearAllMocks();
  contas = { vence: parada(31, 8), avisa: parada(24), cedo: parada(3) };
  banco = bancoFalso(() => ({ data: Object.keys(contas).map((id) => ({ id, slug: `slug-${id}`, display_name: id })) }));
  h.config.mockResolvedValue({ exclusao: true, funilId: "funil" });
  h.silencio.mockResolvedValue({ caladas: new Set(), escreveuEm: new Map() });
  h.ler.mockImplementation(async (_a: unknown, id: string) => contas[id]);
  h.avisar.mockResolvedValue(true);
});

describe("limparTestesAbandonados", () => {
  it("⭐ desligada: não lê, não avisa e não apaga", async () => {
    h.config.mockResolvedValue({ exclusao: false, funilId: "funil" });
    expect(await rodar()).toEqual({ avisados: 0, excluidos: 0, falhas: 0 });
    expect(banco.cadeias).toHaveLength(0);
  });

  it("apaga a que venceu, avisa a que está perto e deixa a recente", async () => {
    expect(await rodar()).toEqual({ avisados: 1, excluidos: 1, falhas: 0 });
    expect(h.excluir.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ orgId: "vence", atorId: null, confirmacao: "slug-vence" })]);
    expect(h.avisar.mock.calls[0]!.slice(2)).toEqual([em(-24), em(7), AGORA]);
  });

  it("⭐ a busca só pergunta por quem não tem provedor nem pagamento", async () => {
    await rodar();
    const c = banco.cadeias[0]!;
    expect(valorDoFiltro(c, "eq", "suspended_kind")).toBe("cobranca");
    for (const coluna of ["provedor", "periodo_pago_desde", "proximo_vencimento"]) expect(valorDoFiltro(c, "is", `cobranca_assinaturas.${coluna}`), coluna).toBeNull();
    expect(valorDoFiltro(c, "eq", "cobranca_assinaturas.assinaturas_vivas")).toBe(0);
  });

  it("⭐ quem pediu silêncio não recebe o aviso", async () => {
    contas = { avisa: parada(24) };
    h.silencio.mockResolvedValue({ caladas: new Set(["avisa"]), escreveuEm: new Map() });
    expect(await rodar()).toEqual({ avisados: 0, excluidos: 0, falhas: 0 });
    expect(h.avisar).not.toHaveBeenCalled();
  });

  it("⭐ respondeu ao aviso e ninguém atendeu ainda: não apaga", async () => {
    contas = { vence: parada(40, 9) };
    h.silencio.mockResolvedValue({ caladas: new Set(), escreveuEm: new Map([["vence", em(-8)]]) });
    expect(await rodar()).toEqual({ avisados: 0, excluidos: 0, falhas: 0 });
    expect(h.excluir).not.toHaveBeenCalled();
  });

  it("⭐ sem conseguir ler quem pediu silêncio, ninguém é avisado nem apagado", async () => {
    h.silencio.mockRejectedValue(new Error("fora"));
    expect(await rodar()).toEqual({ avisados: 0, excluidos: 0, falhas: 1 });
    expect(h.excluir).not.toHaveBeenCalled();
  });

  it("interrompida depois do commit: retoma na hora, com a mesma entrada", async () => {
    h.excluir.mockRejectedValueOnce(new ExclusaoInterrompida("rede"));
    expect((await rodar()).excluidos).toBe(1);
    expect(h.excluir.mock.calls[1]![1]).toBe(h.excluir.mock.calls[0]![1]);
  });

  it("⭐ a recusa de uma não segura as outras, e não se tenta de novo", async () => {
    contas = { a: parada(40, 9), b: parada(35, 9) };
    h.excluir.mockRejectedValueOnce(new Error("organizacao_com_cobranca_pendente"));
    expect(await rodar()).toEqual({ avisados: 0, excluidos: 1, falhas: 1 });
    expect(h.excluir).toHaveBeenCalledTimes(2);
  });

  it("no máximo dez por hora", async () => {
    contas = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`c${i}`, parada(40, 9)]));
    expect((await rodar()).excluidos).toBe(10);
  });
});
