import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: h.get, patch: h.patch } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

import { LigarAtendente } from "./LigarAtendente";

const ROTA = "/api/v1/channel-sessions/canal-1/ai-access";
const montar = () => render(<LigarAtendente canalId="canal-1" telefone="+595974000111" telefoneExemplo="+595 981 123456" />);
const autorizar = (numero: string) => {
  fireEvent.change(screen.getByLabelText("Testar primeiro com outro celular"), { target: { value: numero } });
  fireEvent.click(screen.getByRole("button", { name: "Autorizar este número" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  h.get.mockResolvedValue({ data: { mode: "pre_go_live", test_phone_numbers: ["+595981000222"] } });
  h.patch.mockResolvedValue({ data: {} });
});
afterEach(cleanup);

describe("o último toque", () => {
  it("⭐ autorizar um celular mantém os que já estavam na lista e segue em modo de teste", async () => {
    montar();
    autorizar("+595981000333");
    await screen.findByRole("status");
    const [rota, corpo] = h.patch.mock.calls[0] as [string, { mode: string; test_phone_numbers: string[] }];
    expect(rota).toBe(ROTA);
    expect(corpo.mode).toBe("pre_go_live");
    expect(corpo.test_phone_numbers).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Abrir a conversa" }).getAttribute("href")).toBe("https://wa.me/595974000111");
  });

  it("⭐ ligar para todos só depois de confirmar", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Colocar para atender todos os meus clientes" }));
    expect(h.patch).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Sim, ligar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.patch).toHaveBeenCalledWith(ROTA, expect.objectContaining({ mode: "open" }));
  });

  it("não leu a lista: não grava nada por cima e diz que falhou", async () => {
    h.get.mockRejectedValue(new Error("rede"));
    montar();
    autorizar("+595981000333");
    expect((await screen.findByRole("alert")).textContent).toContain("Não consegui salvar");
    expect(h.patch).not.toHaveBeenCalled();
  });
});
