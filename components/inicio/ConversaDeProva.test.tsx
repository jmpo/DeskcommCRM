import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConversaDeProva } from "./ConversaDeProva";

const PREPARAR = "/api/v1/onboarding/atendente";
const TESTAR = "/api/v1/ai/agents/a1/versions/v1/test";
let pedidos: { url: string; corpo: Record<string, unknown> | null }[];
let respostas: Record<string, () => { ok: boolean; status?: number; json: unknown }>;
const aoResponder = vi.fn();
const enviar = () => fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
const campo = () => screen.getByRole("textbox", { name: "Mensagem" }) as HTMLInputElement;

beforeEach(() => {
  aoResponder.mockClear();
  pedidos = [];
  respostas = {
    [PREPARAR]: () => ({ ok: true, json: { data: { agente_id: "a1", versao_id: "v1" } } }),
    [TESTAR]: () => ({ ok: true, json: { data: { status: "completed", final_text: "¿Qué le preparo?" } } }),
  };
  Element.prototype.scrollTo = vi.fn() as never;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    pedidos.push({ url, corpo: init?.body ? JSON.parse(String(init.body)) : null });
    const r = respostas[url]!();
    return { ok: r.ok, status: r.status ?? 200, json: async () => r.json };
  });
  render(<ConversaDeProva negocio="La Espiga" aoResponder={aoResponder} />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a conversa de prova", () => {
  it("⭐ prepara ao abrir e não fala sozinha: quem envia é a pessoa, com a mensagem já escrita", async () => {
    await waitFor(() => expect(pedidos.map((p) => p.url)).toEqual([PREPARAR]));
    expect(campo().value).toBe("Olá, quero fazer um pedido");
    enviar();
    expect(await screen.findByText("¿Qué le preparo?")).toBeTruthy();
    expect(pedidos.filter((p) => p.url === PREPARAR)).toHaveLength(1);
    expect(pedidos.at(-1)?.corpo).toEqual({ sample_message: "Olá, quero fazer um pedido", history: [] });
    expect(aoResponder).toHaveBeenCalledTimes(1);
  });

  it("a segunda pergunta leva a conversa", async () => {
    enviar();
    await screen.findByText("¿Qué le preparo?");
    fireEvent.change(campo(), { target: { value: "¿Hacen envíos?" } });
    enviar();
    await waitFor(() => expect(pedidos.at(-1)?.corpo?.sample_message).toBe("¿Hacen envíos?"));
    expect(pedidos.at(-1)?.corpo?.history).toEqual([
      { direction: "inbound", body: "Olá, quero fazer um pedido" },
      { direction: "outbound", body: "¿Qué le preparo?" },
    ]);
  });

  it.each([
    ["o turno falhou com 200", { ok: true, json: { data: { status: "failed", final_text: "" } } }],
    ["o servidor recusou", { ok: false, status: 503, json: { error: { code: "x" } } }],
  ])("⭐ %s: diz que falhou, devolve a mensagem e não conta como vista", async (_caso, r) => {
    respostas[TESTAR] = () => r;
    enviar();
    expect((await screen.findByRole("alert")).textContent).toMatch(/não conseguiu responder/);
    expect(campo().value).toBe("Olá, quero fazer um pedido");
    expect(aoResponder).not.toHaveBeenCalled();
  });
});

describe("quando preparar falha", () => {
  it("⭐ o envio seguinte prepara de novo, em vez de ficar preso na primeira falha", async () => {
    cleanup();
    pedidos = [];
    respostas[PREPARAR] = () => ({ ok: false, status: 503, json: {} });
    render(<ConversaDeProva negocio="La Espiga" aoResponder={aoResponder} />);
    await waitFor(() => expect(pedidos).toHaveLength(1));
    respostas[PREPARAR] = () => ({ ok: true, json: { data: { agente_id: "a1", versao_id: "v1" } } });
    await waitFor(() => {
      if (!screen.queryByText("¿Qué le preparo?")) enviar();
      expect(screen.getByText("¿Qué le preparo?")).toBeTruthy();
    });
  });
});
