/**
 * A senha com o nome da pessoa ou da empresa VALE nas três portas que aceitam uma senha nova.
 *
 * O #6142 as recusava («A senha não pode conter o nome da marca ou o seu e-mail»). No funil do
 * teste grátis a tela da senha foi onde mais gente parou, e o dono do produto tirou a regra em
 * 28/12/2026: ficam o mínimo do Supabase e a recusa da senha comum.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  marcaDaSaida: vi.fn(),
  signUp: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  getAal: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  loadAuthUser: vi.fn(),
  audit: vi.fn(async () => undefined),
  invalidar: vi.fn(),
  redirect: vi.fn(),
  headers: new Headers({ "x-forwarded-for": "198.51.100.42", "x-request-id": "req-6142" }),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => h.headers) }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: h.marcaDaSaida }));
vi.mock("@/lib/auth/politica-de-cadastro", () => ({ modoDeCadastro: vi.fn(async () => "aberto") }));
vi.mock("@/lib/auth/rate-limit", () => ({
  AUTH_LIMITS: { signup: { limit: 10, windowSeconds: 60 } },
  authRateLimited: vi.fn(async () => false),
  bloqueioProgressivoDeConta: vi.fn(async () => ({ bloqueado: false, degrau: 0 })),
  liberarBloqueioProgressivo: vi.fn(async () => undefined),
  mfaBloqueadoPorFalhas: vi.fn(async () => false),
  registrarFalhaDeMfa: vi.fn(async () => undefined),
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: vi.fn(async () => false) }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: h.loadAuthUser }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarUsuario: h.invalidar }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: h.audit,
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      signUp: h.signUp,
      getUser: h.getUser,
      updateUser: h.updateUser,
      mfa: { getAuthenticatorAssuranceLevel: h.getAal },
      signOut: h.signOut,
    },
    from: () => {
      const chain: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      for (const m of ["select", "eq", "in"]) chain[m] = () => chain;
      return chain;
    },
  })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: () => {
      const chain: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
      };
      for (const m of ["update", "in", "eq"]) chain[m] = () => chain;
      return chain;
    },
  })),
}));

import { signUp } from "./signUp";
import { trocarSenhaProvisoria } from "./trocarSenhaProvisoria";
import { updatePassword } from "./updatePassword";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  h.headers = new Headers({ "x-forwarded-for": "198.51.100.42", "x-request-id": "req-6142" });
  h.marcaDaSaida.mockResolvedValue({ nome: "AcmeCRM" });
  h.signUp.mockResolvedValue({ data: { user: { id: USER_ID }, session: null }, error: null });
  h.getUser.mockResolvedValue({
    data: { user: { id: USER_ID, email: "teodoro.vasquez@empresa.test" } },
    error: null,
  });
  h.getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" } });
  h.updateUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  h.loadAuthUser.mockResolvedValue({
    id: USER_ID,
    email: "teodoro.vasquez@empresa.test",
    full_name: "Teodoro Vasquez",
    avatar_url: null,
    is_platform_admin: false,
    idioma: "pt-BR",
    organizations: [
      {
        organization_id: ORG_ID,
        organization_name: "Empresa",
        role: "agent",
        org_status: "active",
        senha_provisoria: true,
      },
    ],
  });
});

describe.each(["teodoro2026", "AcmeCRM2026"])("a senha %s, com o começo do e-mail ou o nome da marca", (senha) => {
  it("abre a conta no cadastro", async () => {
    const res = await signUp({ org_name: "Empresa Nova", email: "teodoro@empresa.test", password: senha, password_confirm: senha });
    expect(res).toEqual({ ok: true, sessao_ativa: false });
    expect(h.signUp).toHaveBeenCalledTimes(1);
  });

  it("vale ao criar ou redefinir", async () => {
    await updatePassword({ password: senha, password_confirm: senha });
    expect(h.updateUser).toHaveBeenCalledWith({ password: senha });
  });

  it("vale ao trocar a provisória", async () => {
    await trocarSenhaProvisoria({ password: senha, password_confirm: senha });
    expect(h.updateUser).toHaveBeenCalledWith({ password: senha });
  });
});

it("a senha comum continua recusada nas três", async () => {
  const senha = "123456";
  const recusas = [
    await signUp({ org_name: "Empresa Nova", email: "teodoro@empresa.test", password: senha, password_confirm: senha }),
    await updatePassword({ password: senha, password_confirm: senha }),
    await trocarSenhaProvisoria({ password: senha, password_confirm: senha }),
  ];
  expect(recusas.map((r) => r && "error" in r && r.error)).toEqual(["validation_error", "validation_error", "validation_error"]);
  expect(h.signUp).not.toHaveBeenCalled();
  expect(h.updateUser).not.toHaveBeenCalled();
});
