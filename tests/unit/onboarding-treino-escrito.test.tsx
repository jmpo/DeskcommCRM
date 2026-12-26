/** Fork: o passo Treinar chega escrito com o que a pessoa contou, e no teste grátis a tela é curta. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ preparar: vi.fn(), criar: vi.fn() }));
vi.mock("@/app/actions/onboarding/prepararTreino", () => ({ prepararTreino: h.preparar }));
vi.mock("@/app/actions/onboarding/createDefaultAgent", () => ({ createDefaultAgent: h.criar, skipAi: vi.fn() }));
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import { SetupAiForm } from "@/app/onboarding/setup-ai/_form";

const TREINO = { do_que: "ropa", instrucoes: "- Pergunta o tamanho", perguntas: [{ rotulo: "Horário", pergunta: "Que horas abre?" }] };
const montar = (props: { oQueFaz?: string; curto?: boolean } = {}) => render(<SetupAiForm capacidades={["Ver os clientes"]} conferencias={[]} {...props} />);
const enviado = () => h.criar.mock.calls[0]![0] as FormData;

describe("o treino escrito pela IA", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.criar.mockResolvedValue({ ok: true, agent_id: "a", publish_error: "x" });
  });
  afterEach(cleanup);

  it("⭐ mostra o texto pronto, aceita a correção e manda as respostas opcionais, que não somem se a publicação falhar", async () => {
    h.preparar.mockResolvedValue(TREINO);
    montar({ oQueFaz: "ropa" });
    expect(screen.getByRole("status")).toHaveTextContent("Preparando seu atendente");
    const texto = await screen.findByLabelText("Ele vai atender assim");
    expect(texto).toHaveValue("- Pergunta o tamanho");
    fireEvent.change(texto, { target: { value: "- Pergunta a cor" } });
    fireEvent.change(screen.getByLabelText("Que horas abre?"), { target: { value: "9 às 18" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar e continuar" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(enviado().get("instrucoes")).toBe("- Pergunta a cor");
    expect(enviado().getAll("resposta")).toEqual(["9 às 18"]);
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Que horas abre?")).toHaveValue("9 às 18");
  });

  it("⭐ não obriga a esperar: dá para criar enquanto o texto ainda está sendo escrito", async () => {
    h.preparar.mockReturnValue(new Promise(() => {}));
    montar({ oQueFaz: "ropa" });
    fireEvent.click(screen.getByRole("button", { name: "Criar e continuar" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(enviado().has("instrucoes")).toBe(false);
  });

  it("⭐ sem resposta da IA, a tela é a de sempre", async () => {
    h.preparar.mockRejectedValue(new Error("fora do ar"));
    montar({ oQueFaz: "ropa" });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByLabelText("Ele vai atender assim")).toBeNull();
    expect(screen.getByRole("button", { name: "Criar e continuar" })).toBeEnabled();
  });

  it("quem não contou o que vende não gasta chamada", () => {
    montar();
    expect(h.preparar).not.toHaveBeenCalled();
  });

  it("⭐ no teste grátis o que não é decisão vem recolhido, e o jeito de falar vai mesmo sem abrir; fora dele, aberto como sempre", async () => {
    const { unmount } = montar({ curto: true });
    fireEvent.click(screen.getByRole("button", { name: "Criar e continuar" }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    expect(enviado().get("prompt_template")).toBe("ecommerce_friendly");
    expect(screen.getByLabelText(/regras da casa/i, { selector: "textarea" }).closest("details")).not.toBeNull();
    const titulo = () => screen.getByText("O que ele nunca faz");
    expect(titulo().closest("details")).not.toBeNull();
    expect(titulo().closest("details")!.open).toBe(false);
    unmount();
    montar();
    expect(titulo().closest("details")).toBeNull();
  });
});
