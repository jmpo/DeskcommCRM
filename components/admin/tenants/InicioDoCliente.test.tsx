import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const pedir = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiClient: { get: pedir } }));

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

import { InicioDoCliente } from "./InicioDoCliente";

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IdiomaProvider locale="es">
        <InicioDoCliente organizationId="org" />
      </IdiomaProvider>
    </QueryClientProvider>,
  );

describe("InicioDoCliente", () => {
  beforeEach(() => {
    pedir.mockReset();
  });

  it("⭐ em espanhol: o passo que falta, o estado de cada um e o que a pessoa escreveu, sem traduzir a palavra dela", async () => {
    pedir.mockResolvedValue({
      data: {
        falta: "Conectar o WhatsApp", ultimo_acesso: null,
        passos: [{ rotulo: "Seu negócio", estado: "feito" }, { rotulo: "Treinar", estado: "pulado" }, { rotulo: "O telefone dele", estado: "falta" }],
        respostas: [{ rotulo: "O que faz", valor: "Falta", traduzir: false }, { rotulo: "Jeito de falar", valor: "Próximo e caloroso", traduzir: true }],
      },
    });
    montar();
    expect(await screen.findByText("Conectar el WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Nunca entró")).toBeInTheDocument();
    expect(screen.getByText("Lo omitió")).toBeInTheDocument();
    expect(screen.getByText("Cercano y cálido")).toBeInTheDocument();
    expect(screen.getByText("Qué hace:").nextElementSibling).toHaveTextContent("Falta");
  });

  it("já atende: diz isso em vez de um passo", async () => {
    pedir.mockResolvedValue({ data: { falta: null, ultimo_acesso: "2026-12-25T21:00:00Z", passos: [], respostas: [] } });
    montar();
    expect(await screen.findByText("Ya atiende clientes")).toBeInTheDocument();
    expect(screen.getByText("Todavía no completó nada.")).toBeInTheDocument();
  });

  it("⭐ falha de leitura aparece como falha, não como cliente parado", async () => {
    pedir.mockRejectedValue(new Error("500"));
    montar();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo leer el inicio de esta empresa.");
    expect(screen.queryByText("Nunca entró")).toBeNull();
  });
});
