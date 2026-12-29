import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ registrar: vi.fn(), post: vi.fn(), replace: vi.fn(), refresh: vi.fn(), params: new URLSearchParams() }));
vi.mock("@/app/actions/onboarding/registrarNumeroDaGuia", () => ({ registrarNumeroDaGuia: h.registrar }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: h.post } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: h.replace, refresh: h.refresh }), useSearchParams: () => h.params }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ConectarWhatsapp } from "./_client";

const CANAL = { session: "org_x", channel_session_id: "canal-1" };
let leitura: Record<string, unknown>;
let sessoes: string[];
const passar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const montar = (p: Partial<Parameters<typeof ConectarWhatsapp>[0]> = {}) =>
  render(
    <ConectarWhatsapp sessionName="org_x" peloCelular oficial qrDireto={false} concluindoOficial={false} telefoneExemplo="+595 981 000 000" telefoneDoCadastro="+595981111222" {...p} />,
  );
const escolher = (nome: RegExp) => fireEvent.click(screen.getByRole("radio", { name: nome }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.registrar.mockResolvedValue({ ok: true });
  h.params = new URLSearchParams();
  leitura = { ...CANAL, status: "SCAN_QR_CODE" };
  sessoes = [];
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    sessoes.push(`${init?.method ?? "GET"} ${url}`);
    return { ok: true, status: 200, json: async () => ({ data: leitura }) };
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("conectar o primeiro número pela guia", () => {
  it("⭐ escolher não conecta nada: a sessão só sobe no botão", async () => {
    montar();
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    escolher(/Com um QR/);
    escolher(/WhatsApp oficial/);
    await passar(4_000);
    expect(sessoes).toEqual([]);
    expect(h.post).not.toHaveBeenCalled();
  });

  it("com código: o telefone do cadastro já vem escrito, e só esse caminho aparece", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Pedir meu código" }));
    await passar(0);
    expect(sessoes[0]).toBe("POST /api/v1/onboarding/whatsapp/session");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("+595981111222");
    expect(screen.queryByAltText(/Código QR/)).toBeNull();
  });

  it("⭐ do botão «Escanear o QR» da guia: o QR direto, e ao conectar volta para ela", async () => {
    montar({ qrDireto: true });
    await passar(0);
    expect(screen.getByAltText("Código QR para conectar o WhatsApp")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    leitura = { ...CANAL, status: "WORKING" };
    await passar(3_100);
    expect(h.registrar).toHaveBeenCalledTimes(1);
    expect(h.registrar).toHaveBeenCalledWith("org_x");
    expect(h.replace).toHaveBeenCalledWith("/app/primeiros-passos");
  });

  it("⭐ código que vence diz que venceu, e o próximo pede outra sessão", async () => {
    montar({ qrDireto: true });
    await passar(0);
    leitura = { status: "NOT_STARTED", session: null };
    await passar(3_100);
    expect(screen.getByTestId("codigo-vencido")).toBeTruthy();
    leitura = { ...CANAL, status: "SCAN_QR_CODE" };
    fireEvent.click(screen.getByRole("button", { name: "Gerar outro código" }));
    await passar(0);
    expect(sessoes.at(-1)).toBe("POST /api/v1/onboarding/whatsapp/session?restart=1");
  });

  /** Pede o código `espera` ms depois de a sessão subir diante desta tela. */
  async function pedirCodigoDepoisDe(espera: number) {
    h.post.mockResolvedValue({ data: { code: "ABCD-1234" } });
    leitura = { ...CANAL, status: "STARTING" };
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Pedir meu código" }));
    await passar(0);
    leitura = { ...CANAL, status: "SCAN_QR_CODE" };
    await passar(3_100);
    await passar(espera);
    sessoes = [];
    fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
    await passar(0);
  }
  /** A espera do botão anda de segundo em segundo, com um render em cada. */
  async function esperarOBotao() {
    for (let i = 0; i < 40; i += 1) await passar(1_000);
  }
  const trocas = () => sessoes.filter((s) => s.endsWith("?restart=1")).length;

  it("⭐ pediu logo: o código sai da sessão que acabou de subir, sem trocá-la", async () => {
    await pedirCodigoDepoisDe(10_000);
    expect(screen.getByText("ABCD-1234")).toBeTruthy();
    expect(trocas()).toBe(0);
  });

  it("⭐ demorou a escrever o número: a sessão é trocada antes, para o código durar os dois minutos", async () => {
    await pedirCodigoDepoisDe(60_000);
    expect(trocas()).toBe(1);
    expect(screen.getByText("ABCD-1234")).toBeTruthy();
    // O próximo pedido, já fora da espera do botão, volta a trocar: aquela sessão também envelheceu.
    await esperarOBotao();
    fireEvent.click(screen.getByRole("button", { name: "Gerar outro código" }));
    await passar(0);
    expect(trocas()).toBe(2);
  });

  it("⭐ enquanto a sessão nova sobe, o formulário fica na tela com o número escrito", async () => {
    await pedirCodigoDepoisDe(0);
    await esperarOBotao();
    leitura = { ...CANAL, status: "STARTING" };
    h.post.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Gerar outro código" }));
    await passar(4_600);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("+595981111222");
    expect(screen.getByRole("button", { name: "Gerando código…" })).toBeTruthy();
    expect(h.post, "código pedido antes de a sessão subir é recusado").not.toHaveBeenCalled();
    leitura = { ...CANAL, status: "SCAN_QR_CODE" };
    await passar(1_600);
    expect(h.post).toHaveBeenCalledTimes(1);
  });

  it("⭐ a sessão nova não subiu: diz que não gerou, e não pede código à toa", async () => {
    await pedirCodigoDepoisDe(0);
    await esperarOBotao();
    leitura = { ...CANAL, status: "FAILED" };
    h.post.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Gerar outro código" }));
    await passar(0);
    expect(h.post).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Não foi possível gerar o código");
  });

  /** Pede o código, como quem está no celular, e sai da página para digitá-lo no WhatsApp. */
  async function pedirCodigoESair() {
    h.post.mockResolvedValue({ data: { code: "ABCD-1234" } });
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Pedir meu código" }));
    await passar(0);
    fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
    await passar(0);
    expect(screen.getByText("ABCD-1234")).toBeTruthy();
    cleanup();
    h.post.mockClear();
  }

  it("⭐ foi ao WhatsApp digitar e voltou: o mesmo código continua na tela, sem pedir outro", async () => {
    await pedirCodigoESair();
    await passar(20_000);
    montar();
    await passar(0);
    expect(screen.getByText("ABCD-1234")).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("+595981111222");
    expect(h.post, "outro código anularia o que ela está digitando").not.toHaveBeenCalled();
  });

  it.each([
    { caso: "a sessão subiu de novo", antes: 20_000, status: "STARTING" },
    { caso: "passou o tempo do código", antes: 170_000, status: "SCAN_QR_CODE" },
  ])("⭐ voltou e $caso: o código velho não aparece", async ({ antes, status }) => {
    await pedirCodigoESair();
    await passar(antes);
    leitura = { ...CANAL, status };
    montar();
    await passar(0);
    if (screen.queryByRole("button", { name: "Pedir meu código" })) fireEvent.click(screen.getByRole("button", { name: "Pedir meu código" }));
    await passar(0);
    leitura = { ...CANAL, status: "SCAN_QR_CODE" };
    await passar(3_100);
    expect(screen.getByRole("button", { name: "Gerar código" })).toBeTruthy();
    expect(screen.queryByText("ABCD-1234")).toBeNull();
  });

  it("oficial: quem já usa o número segue com o app; número novo, não", async () => {
    h.post.mockRejectedValue(new Error("Não foi possível abrir a conexão."));
    montar();
    escolher(/WhatsApp oficial/);
    fireEvent.click(screen.getByRole("button", { name: "Continuar com o Facebook" }));
    await passar(0);
    expect(h.post).toHaveBeenLastCalledWith("/api/v1/channels/partner/um-clique", { acao: "iniciar", coexistencia: true });
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível abrir a conexão.");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Continuar com o Facebook" }));
    await passar(0);
    expect(h.post).toHaveBeenLastCalledWith("/api/v1/channels/partner/um-clique", { acao: "iniciar", coexistencia: false });
  });

  it("⭐ a volta da Meta se conclui aqui, uma vez só, e leva à guia", async () => {
    h.params = new URLSearchParams("parceiro_estado=e1&parceiro_conta=c1");
    h.post.mockResolvedValue({ data: { agente: "publicado" } });
    montar({ concluindoOficial: true });
    await passar(0);
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.post.mock.calls[0]![1]).toMatchObject({ acao: "concluir", estado: "e1", account_id: "c1" });
    expect(h.replace).toHaveBeenLastCalledWith("/app/primeiros-passos");
  });

  it("sem o oficial nesta instalação, a opção não aparece", () => {
    montar({ oficial: false });
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });
});
