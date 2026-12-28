import { beforeEach, describe, expect, it, vi } from "vitest";

import { bancoFalso, type Cadeia, type Resposta } from "@/tests/helpers/banco-falso-da-cobranca";

const h = vi.hoisted(() => ({ modulo: vi.fn(), cliente: null as unknown }));
vi.mock("@/lib/env", () => ({ env: { NUVEMSHOP_ENABLED: false } }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: h.modulo }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => h.cliente }));

import { comecaCurto, contaDoPrimeiroAcesso, contextoDoWizard } from "./contexto";

let assinatura: Resposta;
let vinculo: Resposta;
let filtros: string[];

beforeEach(() => {
  h.modulo.mockResolvedValue(true);
  assinatura = { data: { organization_id: "org-1" } };
  vinculo = { data: { organization_id: "org-1", organizations: { onboarded_at: null, onboarding_state: { cadastro: { ramo: "Ropa" } } } } };
  filtros = [];
  h.cliente = bancoFalso((c: Cadeia) => {
    for (const p of c.passos) if (p.metodo === "eq" || p.metodo === "is") filtros.push(`${c.tabela}.${p.args.join("=")}`);
    return c.tabela === "cobranca_assinaturas" ? assinatura : vinculo;
  }).cliente;
});

describe("comecaCurto", () => {
  it("⭐ é de quem tem plano numa instalação que cobra", async () => {
    expect(await comecaCurto("org-1")).toBe(true);
    expect(filtros).toEqual(["cobranca_assinaturas.organization_id=org-1"]);
    expect(await contextoDoWizard("org-1")).toEqual({ lojaLigada: false, curto: true });
  });

  it("empresa isenta, instalação sem cobrança e leitura que falha seguem no início completo", async () => {
    assinatura = { data: null };
    expect(await comecaCurto("org-1")).toBe(false);
    assinatura = { data: { organization_id: "org-1" } };
    h.modulo.mockResolvedValue(false);
    expect(await comecaCurto("org-1")).toBe(false);
    h.modulo.mockRejectedValue(new Error("banco"));
    expect(await comecaCurto("org-1")).toBe(false);
  });
});

describe("contaDoPrimeiroAcesso", () => {
  it("⭐ só o vínculo vigente da própria pessoa conta", async () => {
    expect(await contaDoPrimeiroAcesso("u-1")).toEqual({ curto: true, voltando: false });
    expect(filtros).toEqual(expect.arrayContaining(["user_organizations.user_id=u-1", "user_organizations.revoked_at="]));
  });

  it.each([
    ["contou o que vende e saiu", { onboarded_at: null, onboarding_state: { welcome: {} } }],
    ["já estava dentro", { onboarded_at: "2026-12-28T00:00:00Z", onboarding_state: null }],
  ])("volta reconhecida: %s", async (_caso, organizations) => {
    vinculo = { data: { organization_id: "org-1", organizations } };
    expect((await contaDoPrimeiroAcesso("u-1")).voltando).toBe(true);
  });

  it("⭐ sem plano, ou sem conseguir ler, a senha continua sendo a primeira tela", async () => {
    assinatura = { data: null };
    expect((await contaDoPrimeiroAcesso("u-1")).curto).toBe(false);
    vinculo = { data: null };
    expect(await contaDoPrimeiroAcesso("u-1")).toEqual({ curto: false, voltando: false });
  });
});
