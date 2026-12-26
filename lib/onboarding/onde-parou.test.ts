import { describe, expect, it } from "vitest";

import type { OnboardingState } from "@/lib/schemas/onboarding";

import { ondeParou, respostasDoInicio } from "./onde-parou";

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
    ["na lista, pulou o telefone", PULOU_TUDO, { terminou: false }, "Conectar o WhatsApp"],
  ])("%s", (_nome, state, o, esperado) => expect(ondeParou(state, TESTE, o)).toBe(esperado));

  it("quem não está em teste segue a ordem de sempre: o telefone antes de treinar", () => {
    expect(ondeParou({ welcome }, { lojaLigada: false }, { terminou: false, fatos: FATOS })).toBe("Conectar o WhatsApp");
  });
});

describe("respostasDoInicio", () => {
  it("mostra o que a pessoa escreveu, e nada do que ela pulou", () => {
    expect(respostasDoInicio({ welcome, ai }, "Sofía").map((r) => [r.rotulo, r.valor, r.traduzir])).toEqual([
      ["Negócio", "Parrilla París", false],
      ["O que faz", "Parrillero", false],
      ["Onde atende", "Bogotá", true],
      ["Atendente de IA", "Sofía", false],
      ["Jeito de falar", "Próximo e caloroso", true],
    ]);
    expect(respostasDoInicio(PULOU_TUDO, "Asistente IA").map((r) => r.rotulo)).toEqual(["Negócio", "O que faz", "Onde atende"]);
    expect(respostasDoInicio({}, null)).toEqual([]);
  });
});
