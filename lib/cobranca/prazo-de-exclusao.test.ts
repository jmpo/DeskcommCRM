import { describe, expect, it } from "vitest";

import { cabeAvisar, cabeExcluir, prazoDeExclusao } from "./prazo-de-exclusao";
import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const AGORA = new Date("2027-02-20T15:00:00Z");
const em = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000);
const s = (p: Partial<SituacaoDoTeste> = {}): SituacaoDoTeste => ({
  organizationId: "o", status: "suspended", suspendedKind: "cobranca", suspensaEm: em(-24), ultimoAcesso: em(-50), estado: "em_atraso", criadaEm: em(-50), trialAte: em(-26),
  idioma: "es", fuso: "America/Asuncion", dono: { id: "u", email: "a@b.test" }, nome: null, entrou: true, conectou: false, atendendo: false, falta: null, senhaPendente: true, enviadas: {}, ...p,
});
const decidir = (p: Partial<SituacaoDoTeste>, semAviso = false, escreveuEm: Date | null = null) => {
  const prazo = prazoDeExclusao(s(p), AGORA, { semAviso, escreveuEm });
  return prazo && { avisar: cabeAvisar(prazo, AGORA), excluir: cabeExcluir(prazo, AGORA, semAviso), em: Math.round((prazo.excluiEm.getTime() - AGORA.getTime()) / 86_400_000) };
};

describe("prazoDeExclusao", () => {
  it.each<[string, Partial<SituacaoDoTeste>, boolean, ReturnType<typeof decidir>]>([
    ["em teste não tem prazo", { status: "active", suspendedKind: null, suspensaEm: null }, false, null],
    ["⭐ suspensa pelo administrador não tem prazo", { suspendedKind: "administrativa" }, false, null],
    ["parada há 10 dias", { suspensaEm: em(-10) }, false, { avisar: false, excluir: false, em: 20 }],
    ["faltam 6 dias: avisa e dá 7", {}, false, { avisar: true, excluir: false, em: 7 }],
    ["⭐ chave ligada tarde: 90 dias parada, avisa hoje e não apaga", { suspensaEm: em(-90) }, false, { avisar: true, excluir: false, em: 7 }],
    ["avisada há 6 dias", { suspensaEm: em(-90), enviadas: { apagar: em(-6).toISOString() } }, false, { avisar: false, excluir: false, em: 1 }],
    ["avisada há 7 dias e 30 parada", { suspensaEm: em(-30), enviadas: { apagar: em(-7).toISOString() } }, false, { avisar: false, excluir: true, em: 0 }],
    ["⭐ voltou a entrar depois do aviso: o prazo recomeça", { suspensaEm: em(-40), ultimoAcesso: em(-2), enviadas: { apagar: em(-10).toISOString() } }, false, { avisar: false, excluir: false, em: 28 }],
    ["⭐ pediu silêncio: sai no prazo sem aviso", { suspensaEm: em(-30) }, true, { avisar: true, excluir: true, em: 0 }],
    ["pediu silêncio e ainda não chegou o dia", { suspensaEm: em(-29) }, true, { avisar: true, excluir: false, em: 1 }],
  ])("%s", (_n, p, semAviso, esperado) => expect(decidir(p, semAviso)).toEqual(esperado));

  it("⭐ escreveu depois do aviso: o prazo recomeça, e o que escreveu antes da suspensão não conta", () => {
    const avisada = { suspensaEm: em(-40), enviadas: { apagar: em(-9).toISOString() } };
    expect(decidir(avisada, false, em(-8))).toEqual({ avisar: false, excluir: false, em: 22 });
    expect(decidir(avisada, false, em(-45))).toMatchObject({ excluir: true });
  });
});
