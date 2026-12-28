import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ ctx: vi.fn(), estado: vi.fn(), gravar: vi.fn(), escrever: vi.fn() }));
vi.mock("./_shared", () => {
  class OnboardingError extends Error {}
  return { OnboardingError, requireOnboardingCtx: h.ctx, loadOnboardingState: h.estado, patchOnboardingState: h.gravar, idiomaDaEmpresa: async () => "es" };
});
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: () => "pool" }));
vi.mock("@/lib/onboarding/treino", () => ({ escreverTreino: h.escrever }));

import { OnboardingError } from "./_shared";
import { prepararTreino } from "./prepararTreino";

const PRONTO = { do_que: "ropa", instrucoes: "- x", perguntas: [] };

describe("prepararTreino", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.ctx.mockResolvedValue({ orgId: "org", orgName: "Mela" });
    h.estado.mockResolvedValue({ state: { welcome: { o_que_faz: " ropa " } } });
    h.escrever.mockResolvedValue(PRONTO);
  });

  it("escreve com o que ela contou e com o ramo do formulário do site, e guarda", async () => {
    expect(await prepararTreino()).toEqual(PRONTO);
    expect(h.escrever).toHaveBeenLastCalledWith("pool", "org", "Mela", "ropa", "es", undefined);
    expect(h.gravar).toHaveBeenCalledWith("org", { treino: PRONTO });
    h.estado.mockResolvedValue({ state: { cadastro: { ramo: "Comercio / Retail" }, welcome: { o_que_faz: "ropa" } } });
    await prepararTreino();
    expect(h.escrever).toHaveBeenLastCalledWith("pool", "org", "Mela", "ropa", "es", "Comercio / Retail");
  });

  it("⭐ recarregar não paga outra chamada; mudar o que o negócio faz, sim", async () => {
    h.estado.mockResolvedValue({ state: { welcome: { o_que_faz: "ropa" }, treino: PRONTO } });
    expect(await prepararTreino()).toEqual(PRONTO);
    expect(h.escrever).not.toHaveBeenCalled();
    h.estado.mockResolvedValue({ state: { welcome: { o_que_faz: "zapatos" }, treino: PRONTO } });
    await prepararTreino();
    expect(h.escrever).toHaveBeenCalledOnce();
  });

  it("⭐ sem resposta não há o que pedir, e IA que falha não apaga o que havia", async () => {
    h.estado.mockResolvedValue({ state: { welcome: {} } });
    expect(await prepararTreino()).toBeNull();
    expect(h.escrever).not.toHaveBeenCalled();
    h.estado.mockResolvedValue({ state: { welcome: { o_que_faz: "ropa" } } });
    h.escrever.mockResolvedValue(null);
    expect(await prepararTreino()).toBeNull();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("sessão sem permissão: a tela segue sem o texto", async () => {
    h.ctx.mockRejectedValue(new OnboardingError("forbidden", "x"));
    expect(await prepararTreino()).toBeNull();
  });
});
