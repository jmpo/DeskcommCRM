import { describe, expect, it } from "vitest";

import type { OnboardingState } from "@/lib/schemas/onboarding";

import { ondeParou, oQuePreencheu, type ContaDoInicio } from "./onde-parou";

const TESTE = { lojaLigada: false, verAntesDeConectar: true };
const FATOS = { entrou: true, conectou: false, atendendo: false };
const welcome = { accepted_at: "x", timezone: "America/Bogota", display_name: "Parrilla París", o_que_faz: "Parrillero" };
const ai = { agent_id: "a", prompt_template: "ecommerce_friendly" };
const PULOU_TUDO: OnboardingState = {
  welcome, ai: { agent_id: "", prompt_template: "skipped", skipped: true }, teste: { skipped: true },
  whatsapp: { status: "skipped", skipped: true }, funil: { skipped: true }, team: { invites_sent: 0, skipped: true },
};

describe("ondeParou", () => {
  it.each<[string, OnboardingState, { terminou: boolean; fatos?: typeof FATOS }, string | null]>([
    ["nunca entrou, mesmo com o assistente vazio", {}, { terminou: false, fatos: { ...FATOS, entrou: false } }, "Criar a senha e entrar"],
    ["entrou e não preencheu", {}, { terminou: false, fatos: FATOS }, "Contar o que o negócio faz"],
    ["contou do negócio: no teste, vem treinar antes do telefone", { welcome }, { terminou: false, fatos: FATOS }, "Treinar o atendente"],
    ["treinou e testou", { welcome, ai, teste: { respondeu: true } }, { terminou: false, fatos: FATOS }, "Conectar o WhatsApp"],
    ["⭐ pulou tudo: não é \"terminar\", é conectar", PULOU_TUDO, { terminou: false, fatos: FATOS }, "Conectar o WhatsApp"],
    ["conectou e não ligou", PULOU_TUDO, { terminou: true, fatos: { ...FATOS, conectou: true } }, "Ligar o atendente"],
    ["⭐ terminou sem passar pelos passos (empresa antiga): vale o fato, não o assistente", {}, { terminou: true, fatos: { ...FATOS, conectou: true } }, "Ligar o atendente"],
    ["⭐ já atende: nada falta, seja qual for o assistente", {}, { terminou: false, fatos: { entrou: true, conectou: true, atendendo: true } }, null],
    ["na lista, sem os fatos: vazio não acusa ninguém", {}, { terminou: false }, "Ainda não começou"],
    ["⭐ na lista, o que veio do formulário do site não é ter começado", { cadastro: { ramo: "Ropa" } }, { terminou: false }, "Ainda não começou"],
    ["na lista, pulou o telefone", PULOU_TUDO, { terminou: false }, "Conectar o WhatsApp"],
  ])("%s", (_nome, state, o, esperado) => expect(ondeParou(state, TESTE, o)).toBe(esperado));

  it("quem não está em teste segue a ordem de sempre: o telefone antes de treinar", () => {
    expect(ondeParou({ welcome }, { lojaLigada: false }, { terminou: false, fatos: FATOS })).toBe("Conectar o WhatsApp");
  });
});

describe("oQuePreencheu", () => {
  const VAZIA: ContaDoInicio = { atendente: null, canais: [], quadro: null };
  const CONTA: ContaDoInicio = {
    atendente: { nome: "Sofía", instrucoes: "Atiendes a los clientes de Parrilla París" },
    canais: [{ telefone: "+573001112233", conectado: true, aberto: false }],
    quadro: { nome: "Ventas", colunas: ["Nuevo", "Pagó"] },
  };
  const ver = (passo: string, state: OnboardingState, conta = CONTA) => oQuePreencheu(passo, state, conta).map((d) => [d.rotulo, d.valor, d.traduzir]);
  const treino = { do_que: "Parrillero", instrucoes: "- x", perguntas: [], respostas: [{ rotulo: "Horario", valor: "de 9 a 18" }] };

  it("⭐ cada passo mostra o que a pessoa pôs nele, sem marcar para traduzir a palavra dela", () => {
    expect(ver("welcome", { welcome })).toEqual([["Negócio", "Parrilla París", false], ["O que faz", "Parrillero", false], ["Onde atende", "Colômbia", true]]);
    expect(ver("setup-ai", { ai, treino })).toEqual([
      ["Atendente de IA", "Sofía", false], ["Jeito de falar", "Próximo e caloroso", true], ["Horario", "de 9 a 18", false],
      ["Instruções", "Atiendes a los clientes de Parrilla París", false],
    ]);
    expect(ver("testar", { teste: { respondeu: true } })).toEqual([["Ele respondeu", "Sim", true]]);
    expect(ver("connect-whatsapp", {})).toEqual([["Número", "+573001112233", false], ["Conexão", "Conectado", true], ["A IA responde a", "Só aos números de teste", true]]);
    expect(ver("funil", { funil: {} as never })).toEqual([["Ventas", "Nuevo · Pagó", false]]);
    expect(ver("invite-team", { team: { invites_sent: 2 } })).toEqual([["Convites enviados", "2", false]]);
  });

  it("⭐ passo pulado ou não alcançado não inventa dado, mesmo com o atendente e o quadro que já nascem na conta", () => {
    for (const passo of ["setup-ai", "testar", "funil", "invite-team"]) {
      expect(ver(passo, PULOU_TUDO), passo).toEqual([]);
      expect(ver(passo, {}), passo).toEqual([]);
    }
    expect(ver("welcome", {})).toEqual([]);
    expect(ver("connect-whatsapp", {}, VAZIA)).toEqual([]);
  });
});
