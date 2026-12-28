import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fatos: vi.fn() }));
vi.mock("./guia-de-inicio", () => ({ lerFatosDaGuia: h.fatos }));
vi.mock("@/lib/auth/primeiro-acesso", () => ({
  senhaPendente: (u: { app_metadata?: { senha_pendente?: boolean } } | null) => u?.app_metadata?.senha_pendente === true,
}));

import { lerFaixaDaGuiaCurta, lerGuiaCurta, montarPassosCurtos } from "./guia-curta";
import type { FatosDaGuia } from "./guia-de-inicio";

const NADA: FatosDaGuia = { canais: [], agentePublicado: false, conhecimento: false, iaRespondeu: false, retornoAtivo: false, pessoas: 1 };
const DEPOIS_DO_INICIO = { viu: true, temMemoria: false, semSenha: true };
const feitos = (f: Partial<FatosDaGuia>, o: Partial<typeof DEPOIS_DO_INICIO> = {}) =>
  montarPassosCurtos({ ...NADA, ...f }, { ...DEPOIS_DO_INICIO, ...o }).filter((p) => p.feito).map((p) => p.id);

describe("montarPassosCurtos", () => {
  it("⭐ quem acabou de entrar já tem dois feitos, e a senha é a última", () => {
    expect(feitos({})).toEqual(["contou", "viu"]);
    expect(montarPassosCurtos(NADA, DEPOIS_DO_INICIO).map((p) => p.id)).toEqual(["contou", "viu", "numero", "conhecimento", "ativar", "senha"]);
  });

  it("quem entrou sem testar tem o passo pendente, e uma resposta de verdade o fecha", () => {
    expect(feitos({}, { viu: false })).toEqual(["contou"]);
    expect(feitos({ iaRespondeu: true }, { viu: false })).toContain("viu");
  });

  it("⭐ número conectado em modo de teste não é resposta ativada", () => {
    expect(feitos({ canais: [{ utilizavel: true, aberto: false }], agentePublicado: true })).toEqual(["contou", "viu", "numero"]);
    expect(feitos({ canais: [{ utilizavel: true, aberto: true }] })).not.toContain("ativar");
    expect(feitos({ canais: [{ utilizavel: false, aberto: true }], agentePublicado: true })).toEqual(["contou", "viu"]);
    expect(feitos({ canais: [{ utilizavel: true, aberto: true }], agentePublicado: true })).toContain("ativar");
  });

  it("preços escritos na memória contam, como um arquivo enviado", () => {
    expect(feitos({}, { temMemoria: true })).toContain("conhecimento");
    expect(feitos({ conhecimento: true })).toContain("conhecimento");
  });

  it("feito, o título conta o que a pessoa fez", () => {
    const senha = (semSenha: boolean) => montarPassosCurtos(NADA, { ...DEPOIS_DO_INICIO, semSenha }).at(-1)?.titulo;
    expect(senha(true)).toBe("Crie sua senha");
    expect(senha(false)).toBe("Criou sua senha");
  });
});

describe("lerGuiaCurta", () => {
  let org: { data: unknown; error: unknown };
  let memoria: { data: unknown; error: unknown };
  let filtros: string[];
  const admin = () =>
    ({
      from: (tabela: string) => {
        const q = {
          select: () => q,
          eq: (campo: string, valor: string) => (filtros.push(`${tabela}.${campo}=${valor}`), q),
          maybeSingle: async () => (tabela === "organizations" ? org : memoria),
        };
        return q;
      },
      auth: { admin: { getUserById: async () => ({ data: { user: { app_metadata: { senha_pendente: true } } }, error: null }) } },
    }) as never;

  beforeEach(() => {
    filtros = [];
    org = { data: { onboarding_state: { teste: { respondeu: true } } }, error: null };
    memoria = { data: null, error: null };
    h.fatos.mockResolvedValue(NADA);
  });

  it("⭐ lê só a organização pedida, e a faixa diz o próximo passo", async () => {
    expect(await lerGuiaCurta(admin(), "org-1", "u")).toMatchObject({ feitos: 2, completa: false });
    expect(filtros.sort()).toEqual(["org_memory_pointers.organization_id=org-1", "organizations.id=org-1"]);
    expect(await lerFaixaDaGuiaCurta(admin(), "org-1", "u")).toEqual({ feitos: 2, total: 6, proximo: "Conecte seu WhatsApp" });
  });

  it("⭐ leitura que falha não vira guia errada", async () => {
    memoria = { data: null, error: { message: "x" } };
    expect(await lerGuiaCurta(admin(), "org-1", "u")).toBeNull();
    expect(await lerFaixaDaGuiaCurta(admin(), "org-1", "u")).toBeNull();
    memoria = { data: null, error: null };
    h.fatos.mockResolvedValue(null);
    expect(await lerGuiaCurta(admin(), "org-1", "u")).toBeNull();
  });
});
