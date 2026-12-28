import { beforeEach, describe, expect, it, vi } from "vitest";

import { argumentos, bancoFalso, operacao, type BancoFalso, type Cadeia, type Resposta } from "@/tests/helpers/banco-falso-da-cobranca";

const h = vi.hoisted(() => ({ estado: vi.fn(), patch: vi.fn(), publicar: vi.fn(), escrever: vi.fn(), audit: vi.fn() }));
vi.mock("@/app/actions/onboarding/_shared", () => ({ loadOnboardingState: h.estado, patchOnboardingState: h.patch, idiomaDaEmpresa: async () => "es" }));
vi.mock("@/lib/ai/agents/first-publication", () => ({ publishFirstVersion: h.publicar }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("./treino", async (original) => ({ ...(await original<object>()), escreverTreino: h.escrever }));

import { ondeTrabalha } from "@/lib/ai/agents/prompt-do-onboarding";

import { prepararAtendente } from "./preparar-atendente";

const O = { orgId: "org-1", orgName: "La Espiga", userId: "u-1", requestId: "r" };
const VENDE = "Rotisería: pollos y empanadas";
const rascunho = (p: object = {}) => ({ id: "v-1", status: "draft", provisioning_origin: "onboarding", version_number: 1, ...p });
let agente: Record<string, unknown> | null;
let versao: Record<string, unknown> | null;
let aoInserir: Resposta;
let banco: BancoFalso;

beforeEach(() => {
  vi.clearAllMocks();
  agente = null;
  versao = null;
  aoInserir = { data: { id: "a-1" } };
  h.estado.mockResolvedValue({ state: { welcome: { o_que_faz: VENDE }, cadastro: { ramo: "Comida" } } });
  h.escrever.mockResolvedValue({ do_que: VENDE, instrucoes: "- Pregunta para cuántas personas", perguntas: [], respostas: [] });
  h.publicar.mockImplementation(async () => {
    versao = rascunho({ id: "v-nova" });
    return { published: false, reason: "sem_canal" };
  });
  banco = bancoFalso((c: Cadeia) => {
    const op = operacao(c);
    if (c.tabela === "ai_agents") return op === "insert" ? aoInserir : op === "update" ? {} : { data: agente };
    if (c.tabela === "ai_agent_versions") return op === "delete" ? { data: [{ id: "v-1" }] } : { data: versao };
    return {};
  });
});
const preparar = () => prepararAtendente(banco.cliente as never, {} as never, O);
const escritas = (tabela: string, op: string) => banco.cadeias.filter((c) => c.tabela === tabela && operacao(c) === op);

describe("prepararAtendente", () => {
  it("⭐ nasce do que a pessoa contou, em rascunho e na empresa dela", async () => {
    expect(await preparar()).toEqual({ ok: true, agenteId: "a-1", versaoId: "v-nova" });
    const [linha] = argumentos(escritas("ai_agents", "insert")[0]!, "insert") as [Record<string, unknown>];
    expect(linha).toMatchObject({ organization_id: "org-1", is_default: true, created_by: "u-1", name: "Asistente IA" });
    expect(linha.system_prompt).toContain(VENDE);
    expect(linha.system_prompt).toContain("Pregunta para cuántas personas");
    expect(h.patch).toHaveBeenCalledWith("org-1", expect.objectContaining({ ai: { agent_id: "a-1", prompt_template: "ecommerce_friendly" } }));
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "onboarding.ai_configured", organizationId: "org-1" }));
  });

  it("⭐ abrir a tela de novo não cria outro nem gasta IA", async () => {
    agente = { id: "a-1", published_version_id: null, archived_at: null, system_prompt: `x ${ondeTrabalha("La Espiga", VENDE, "es")} y` };
    versao = rascunho();
    expect(await preparar()).toEqual({ ok: true, agenteId: "a-1", versaoId: "v-1" });
    expect(h.escrever).not.toHaveBeenCalled();
    expect(h.publicar).not.toHaveBeenCalled();
    expect(banco.cadeias.every((c) => !["insert", "update", "delete"].includes(operacao(c) ?? ""))).toBe(true);
  });

  it("⭐ já no ar, o texto é de quem o edita: nada muda", async () => {
    agente = { id: "a-1", published_version_id: "v-9", archived_at: null, system_prompt: "outro texto" };
    expect(await preparar()).toEqual({ ok: true, agenteId: "a-1", versaoId: "v-9" });
    expect(h.publicar).not.toHaveBeenCalled();
  });

  it("voltou e contou outra coisa: o rascunho antigo sai e nasce o do texto novo", async () => {
    agente = { id: "a-1", published_version_id: null, archived_at: null, system_prompt: "vende zapatos" };
    versao = rascunho();
    expect(await preparar()).toEqual({ ok: true, agenteId: "a-1", versaoId: "v-nova" });
    expect(escritas("ai_agent_versions", "delete")).toHaveLength(1);
    expect(escritas("ai_agents", "insert")).toHaveLength(0);
  });

  it("⭐ versão que não nasceu do início não é apagada", async () => {
    agente = { id: "a-1", published_version_id: null, archived_at: null, system_prompt: "vende zapatos" };
    versao = rascunho({ provisioning_origin: null });
    expect(await preparar()).toEqual({ ok: true, agenteId: "a-1", versaoId: "v-1" });
    expect(escritas("ai_agent_versions", "delete")).toHaveLength(0);
  });

  it("a IA que não escreve o texto não impede o atendente de existir", async () => {
    h.escrever.mockResolvedValue(null);
    expect((await preparar()).ok).toBe(true);
    expect(h.patch.mock.calls[0]![1]).not.toHaveProperty("treino");
  });

  it("falha do banco vira motivo para o log, nunca um atendente inventado", async () => {
    aoInserir = { data: null, error: { code: "42501", message: "sem permissão" } };
    expect(await preparar()).toEqual({ ok: false, motivo: "sem permissão" });
  });
});
