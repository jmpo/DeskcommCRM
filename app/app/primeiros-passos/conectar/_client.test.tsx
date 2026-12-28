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
