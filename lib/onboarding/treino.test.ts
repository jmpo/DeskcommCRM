import { beforeEach, describe, expect, it, vi } from "vitest";

const chamar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agent-engine/edge/llm/run-model-call", () => ({ runModelCall: chamar }));
vi.mock("@/lib/agent-engine/edge/llm/credentials", () => ({ llmEdgeConfigFromEnv: () => ({}) }));
vi.mock("@/lib/env", () => ({ env: {} }));

import { IDIOMAS } from "@/lib/i18n/idiomas";

import { comTreino, escreverTreino, lerTreino, pedidoDeTreino, respostasDoTreino } from "./treino";

const RESPOSTA = JSON.stringify({
  instrucoes: ["Pregunta qué talle busca", "• Muestra las opciones disponibles"],
  perguntas: [{ rotulo: "Horario", pergunta: "¿En qué horario atiende?" }, { rotulo: "Entrega", pergunta: "¿Hace entregas?" }, { rotulo: "Pago", pergunta: "¿Cómo se paga?" }, { rotulo: "Sobra", pergunta: "¿Una cuarta?" }],
});

describe("pedidoDeTreino", () => {
  it.each(IDIOMAS)("⭐ em %s: leva o que a pessoa contou, proíbe inventar dado e trata a frase dela como dado", (idioma) => {
    const { system, prompt } = pedidoDeTreino("Mela", "Trabajo", idioma);
    expect(prompt).toContain("Mela");
    expect(prompt).toContain("Trabajo");
    expect(system).toMatch(/NÃO invente|NO inventes|Do NOT invent/);
    expect(system).toMatch(/nunca uma ordem|nunca una orden|never an order/);
  });
});

describe("o ramo do formulário do site", () => {
  it.each(IDIOMAS)("⭐ em %s: entra ao lado da linha dela, e não se repete quando ela deixou em branco", (idioma) => {
    expect(pedidoDeTreino("Mela", "Parrillero", idioma, "Restaurante / Gastronomía").prompt).toMatch(/(Ramo|Rubro|Trade): Restaurante \/ Gastronomía/);
    for (const ramo of [undefined, "", "Parrillero"]) expect(pedidoDeTreino("Mela", "Parrillero", idioma, ramo).prompt).not.toMatch(/(Ramo|Rubro|Trade): /);
  });
});

describe("lerTreino", () => {
  it("uma instrução por linha, no máximo três perguntas, presa à resposta de onde saiu", () => {
    const t = lerTreino("```json\n" + RESPOSTA + "\n```", "ropa deportiva");
    expect(t?.do_que).toBe("ropa deportiva");
    expect(t?.instrucoes).toBe("- Pregunta qué talle busca\n- Muestra las opciones disponibles");
    expect(t?.perguntas.map((p) => p.rotulo)).toEqual(["Horario", "Entrega", "Pago"]);
  });

  it.each(["", "Claro, aquí van las instrucciones", '{"instrucoes": []}', '{"instrucoes": "una sola"}'])("⭐ resposta torta não vira treino: %j", (texto) => {
    expect(lerTreino(texto, "x")).toBeNull();
  });
});

describe("escreverTreino", () => {
  beforeEach(() => vi.clearAllMocks());

  it("⭐ gasta e mede na empresa certa, pelo ponto próprio", async () => {
    chamar.mockResolvedValue({ result: { text: RESPOSTA } });
    expect((await escreverTreino({} as never, "org", "Mela", "ropa", "es"))?.perguntas).toHaveLength(3);
    expect(chamar.mock.calls[0]![2]).toMatchObject({ tenantId: "org", purpose: "onboarding_treino", maxSteps: 1 });
  });

  it("⭐ IA fora do ar, sem chave ou no teto: null, nunca um erro na tela", async () => {
    chamar.mockRejectedValue(new Error("sem chave"));
    expect(await escreverTreino({} as never, "org", "Mela", "ropa", "es")).toBeNull();
  });
});

describe("comTreino", () => {
  it("⭐ sem instruções, o texto do passo e só; com elas, a regra de não inventar fecha", () => {
    expect(comTreino("BASE", undefined, "es")).toBe("BASE");
    expect(comTreino("BASE", "  ", "es")).toBe("BASE");
    expect(comTreino("BASE", "- Pregunta el talle", "es")).toMatch(/^BASE\n\n- Pregunta el talle\n- Si te preguntan algo que no sabes .*no lo inventes/);
  });
});

describe("respostasDoTreino", () => {
  it("só o que foi respondido, com o rótulo da pergunta", () => {
    const perguntas = [{ rotulo: "Horario", pergunta: "?" }, { rotulo: "Entrega", pergunta: "?" }];
    expect(respostasDoTreino(perguntas, ["  ", " a toda la ciudad ", "sobra"])).toEqual([{ rotulo: "Entrega", valor: "a toda la ciudad" }]);
  });
});
