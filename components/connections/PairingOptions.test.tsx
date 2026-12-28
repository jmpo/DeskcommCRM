import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { PairingOptions } from "./PairingOptions";
const h = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: h.post } }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (value: string) => value }));
beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.post.mockResolvedValue({ data: { code: "ABCD-1234" } });
});
it("keeps QR available and only generates a code after an explicit request", async () => {
  render(<PairingOptions sessionId="channel" qr={<div>QR existente</div>} />);
  expect(screen.getByText("QR existente")).toBeTruthy();
  expect(h.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conectar por código" }));
  fireEvent.change(screen.getByLabelText("Telefone com código do país e DDD"), {
    target: { value: "+55 11 99999-1234" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
  await screen.findByText("ABCD-1234");
  expect(h.post).toHaveBeenCalledWith(
    "/api/v1/channel-sessions/channel/pairing-code",
    { phone_number: "+55 11 99999-1234" },
    expect.anything(),
  );
  expect(screen.queryByText("Conectado!")).toBeNull();
  expect((screen.getByRole("button", { name: "Aguarde 30 s" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "QR Code" }));
  expect(screen.getByText("QR existente")).toBeTruthy();
  expect(screen.queryByText("ABCD-1234")).toBeNull();
});
it("shows a failure and allows returning to QR without generating another code", async () => {
  h.post.mockRejectedValue(new Error("transport"));
  render(<PairingOptions sessionId="channel" qr={<div>QR existente</div>} />);
  fireEvent.click(screen.getByRole("button", { name: "Conectar por código" }));
  fireEvent.change(screen.getByLabelText("Telefone com código do país e DDD"), {
    target: { value: "5511999991234" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Não foi possível"));
  fireEvent.click(screen.getByRole("button", { name: "QR Code" }));
  expect(screen.getByText("QR existente")).toBeTruthy();
  expect(h.post).toHaveBeenCalledTimes(1);
});

afterEach(() => vi.unstubAllGlobals());
it("⭐ no celular abre no código: ninguém escaneia a própria tela", async () => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("coarse") }));
  render(<PairingOptions sessionId="channel" qr={<div>QR existente</div>} />);
  expect(await screen.findByLabelText("Telefone com código do país e DDD")).toBeTruthy();
  expect(screen.queryByText("QR existente")).toBeNull();
  // E o QR continua a um toque, para quem abriu num segundo celular.
  fireEvent.click(screen.getByRole("button", { name: "QR Code" }));
  expect(screen.getByText("QR existente")).toBeTruthy();
});
it("⭐ o número do cadastro vem escrito, gera o código sem digitar nada e não esconde o QR no computador", async () => {
  const lembrar = vi.fn();
  render(<PairingOptions sessionId="channel" qr={<div>QR existente</div>} telefoneDoCadastro="+573001234567" aoDigitarTelefone={lembrar} />);
  expect(screen.getByText("QR existente"), "no computador, o QR segue na frente").toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Conectar por código" }));
  const campo = screen.getByLabelText("Telefone com código do país e DDD") as HTMLInputElement;
  expect(campo.value).toBe("+573001234567");
  expect(screen.getByText(/É o número do seu cadastro/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
  await screen.findByText("ABCD-1234");
  expect(h.post).toHaveBeenCalledWith(expect.anything(), { phone_number: "+573001234567" }, expect.anything());
  expect(lembrar, "o código vence: ao voltar, ela tem de cair no mesmo lugar").toHaveBeenCalledWith("+573001234567");
  fireEvent.change(campo, { target: { value: "+57 300 999" } });
  expect(screen.queryByText(/É o número do seu cadastro/), "trocou: já não é o do cadastro").toBeNull();
});
