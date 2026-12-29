import { beforeEach, describe, expect, it, vi } from "vitest";

import { argumentos, bancoFalso, operacao, valorDoFiltro, type BancoFalso, type Cadeia, type Resposta } from "@/tests/helpers/banco-falso-da-cobranca";

const h = vi.hoisted(() => ({ audit: vi.fn(), config: vi.fn(), funil: vi.fn(), desistiram: vi.fn(), email: vi.fn(), fatos: vi.fn(), getUserById: vi.fn(), ajuda: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "s".repeat(40), NEXT_PUBLIC_APP_URL: "https://app.exemplo.com" } }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("./configuracao", () => ({ recuperacaoDoTeste: h.config }));
vi.mock("./funil-do-teste", () => ({ acompanharNoFunil: h.funil, contasQueDesistiram: h.desistiram }));
vi.mock("@/lib/email/roteador", () => ({ sendEmail: h.email }));
vi.mock("@/lib/onboarding/guia-de-inicio", () => ({ lerFatosDaGuia: h.fatos }));
vi.mock("@/lib/onboarding/ajuda", () => ({ ajudaDeQuemComeca: h.ajuda }));
vi.mock("@/lib/branding/saida", async (original) => ({
  ...(await original<object>()),
  marcaDaSaida: async () => ({ nome: "Chatea", logoUrl: null, accent: "#16a34a", accentFg: "#ffffff" }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { primeiroNome } from "@/lib/onboarding/primeiro-nome";

import { ajudaQueCabe, avisarQueVaiApagar, cabemMaisDias, lerSituacaoDoTeste, recuperarTestes, textoDaAjuda, type SituacaoDoTeste } from "./recuperacao-do-teste";

/** 15 h em Assunção. */
const AGORA = new Date("2026-12-24T18:00:00Z");
const HORA = 3_600_000;
const em = (horas: number) => new Date(AGORA.getTime() + horas * HORA);
const s = (p: Partial<SituacaoDoTeste> = {}): SituacaoDoTeste => ({
  organizationId: "org", status: "active", suspendedKind: null, suspensaEm: null, ultimoAcesso: null, estado: "trial", criadaEm: em(-24), trialAte: em(13 * 24), idioma: "es", fuso: "America/Asuncion",
  dono: { id: "11111111-1111-4111-8111-111111111111", email: "ana@loja.test" }, entrou: false, conectou: false, atendendo: false, nome: "Ana", falta: "Entrar na conta", senhaPendente: true, enviadas: {}, ...p,
});

describe("ajudaQueCabe", () => {
  it.each<[string, Partial<SituacaoDoTeste>, string | null]>([
    ["não entrou, um dia depois", {}, "entrar"],
    ["acabou de se cadastrar", { criadaEm: em(-3) }, null],
    ["já recebeu o primeiro ontem, ainda no 2º dia", { criadaEm: em(-48), enviadas: { entrar: em(-24).toISOString() } }, null],
    ["não entrou, 3 dias depois", { criadaEm: em(-73), enviadas: { entrar: em(-49).toISOString() } }, "entrar_de_novo"],
    ["já recebeu os dois, ainda na 1ª semana", { criadaEm: em(-160), enviadas: { entrar: em(-130).toISOString(), entrar_de_novo: em(-80).toISOString() } }, null],
    ["⭐ uma semana sem entrar: oferece fazer junto", { criadaEm: em(-170), enviadas: { entrar: em(-140).toISOString(), entrar_de_novo: em(-90).toISOString() } }, "juntos"],
    ["fazer junto nunca sai colado no anterior", { criadaEm: em(-200), enviadas: { entrar: em(-140).toISOString(), entrar_de_novo: em(-48).toISOString() } }, null],
    ["já recebeu os três", { criadaEm: em(-250), enviadas: { entrar: em(-220).toISOString(), entrar_de_novo: em(-170).toISOString(), juntos: em(-80).toISOString() } }, null],
    ["entrou e não conectou", { entrou: true, falta: "Conectar o WhatsApp" }, "conectar"],
    ["⭐ entrou e não treinou: o e-mail é do treino, não do WhatsApp", { entrou: true, falta: "Treinar o atendente" }, "treinar"],
    ["⭐ 3 dias depois, ainda sem conectar", { entrou: true, falta: "Conectar o WhatsApp", criadaEm: em(-120), enviadas: { conectar: em(-73).toISOString() } }, "conectar_de_novo"],
    ["2 dias depois ainda é cedo", { entrou: true, falta: "Conectar o WhatsApp", criadaEm: em(-120), enviadas: { conectar: em(-48).toISOString() } }, null],
    ["avançou de treinar para conectar: o e-mail do passo novo", { entrou: true, falta: "Conectar o WhatsApp", criadaEm: em(-96), enviadas: { treinar: em(-48).toISOString() } }, "conectar"],
    ["entrou hoje, mas já recebeu e-mail hoje", { entrou: true, criadaEm: em(-48), enviadas: { entrar: em(-5).toISOString() } }, null],
    ["conectou e não publicou", { entrou: true, conectou: true, enviadas: { conectar: em(-30).toISOString() } }, "publicar"],
    ["⭐ atendendo: nada, nunca", { entrou: true, conectou: true, atendendo: true }, null],
    ["⭐ últimos 3 dias são da régua", { trialAte: em(71) }, null],
    ["pagou", { estado: "ativa" }, null],
    ["suspensa", { status: "suspended", suspendedKind: "administrativa" }, null],
    ["sem e-mail", { dono: { id: "u", email: null } }, null],
  ])("%s", (_nome, p, esperado) => expect(ajudaQueCabe(s(p), AGORA)).toBe(esperado));

  it("⭐ a janela é a hora da EMPRESA, não a do servidor", () => {
    expect(ajudaQueCabe(s({ fuso: "Europe/Madrid" }), AGORA)).toBeNull(); // 19 h
    expect(ajudaQueCabe(s({ fuso: "America/Mexico_City" }), AGORA)).toBe("entrar"); // 12 h
    expect(ajudaQueCabe(s({ fuso: "America/Asuncion" }), new Date("2026-12-24T11:59:00Z"))).toBeNull(); // 8:59
  });
});

describe("cabemMaisDias", () => {
  it.each<[string, Partial<SituacaoDoTeste>, boolean]>([
    ["⭐ último dia sem conectar", { trialAte: em(20) }, true],
    ["ainda faltam dias", { trialAte: em(25) }, false],
    ["já acabou", { trialAte: em(-1) }, false],
    ["⭐ conectou: testou de verdade", { trialAte: em(20), conectou: true }, false],
    ["⭐ já ganhou uma vez", { trialAte: em(20), enviadas: { mais_dias: em(-24 * 7).toISOString() } }, false],
    ["pagou", { trialAte: em(20), estado: "ativa" }, false],
    ["suspensa", { trialAte: em(20), status: "suspended" }, false],
  ])("%s", (_nome, p, esperado) => expect(cabemMaisDias(s(p), AGORA)).toBe(esperado));
});

describe("textoDaAjuda", () => {
  it("⭐ todo botão leva ao link de quem lê: quem nunca criou senha não tem outra porta", () => {
    const o = { idioma: "es" as const, marca: "Chatea", ate: "6 de enero", linkDeEntrada: "https://x/entrar" };
    const ajudas = ["entrar", "entrar_de_novo", "treinar", "conectar", "conectar_de_novo", "publicar", "juntos", "mais_dias"] as const;
    for (const a of ajudas) expect(textoDaAjuda(a, o).botao.href, a).toBe("https://x/entrar");
    expect(textoDaAjuda("entrar", o).corpo).toContain("va hasta el 6 de enero");
    expect(textoDaAjuda("entrar_de_novo", o).titulo).toBe("Su prueba gratis va hasta el 6 de enero");
  });

  it("⭐ nenhum e-mail manda criar a senha para entrar", () => {
    const o = { idioma: "es" as const, marca: "Chatea", ate: "6 de enero", linkDeEntrada: "https://x/entrar" };
    for (const a of ["entrar", "entrar_de_novo"] as const) {
      const { titulo, corpo, botao } = textoDaAjuda(a, o);
      expect(`${titulo} ${corpo} ${botao.rotulo}`).not.toMatch(/cre(e|ar) su contraseña/i);
    }
  });
});

describe("os três e-mails novos falam do passo e da pessoa", () => {
  const o = { idioma: "es" as const, marca: "Chatea", ate: "6 de enero", linkDeEntrada: "https://x/entrar", nome: "Zaira" };
  it("⭐ saúda pelo nome e, sem nome, não deixa buraco", () => {
    expect(textoDaAjuda("treinar", o).corpo).toMatch(/^Hola, Zaira\. Cuéntenos qué vende/);
    expect(textoDaAjuda("treinar", { ...o, nome: null }).corpo).toMatch(/^Cuéntenos qué vende/);
  });
  it("⭐ o último diz qual passo falta, no meio da frase", () => {
    const t = textoDaAjuda("juntos", { ...o, falta: "Conectar o WhatsApp" });
    expect(t.corpo).toContain("va hasta el 6 de enero y le falta un paso: conectar el WhatsApp.");
    expect(t.botao.href).toBe("https://x/entrar");
  });
  it.each([["ZAIRA gómez", "Zaira"], ["  ñata ", "Ñata"], ["595981000111", null], ["🌸 Flor", null], ["J.", null], ["", null], [undefined, null]])(
    "primeiroNome(%j) = %j",
    (bruto, esperado) => expect(primeiroNome(bruto)).toBe(esperado),
  );
});

describe("recuperarTestes", () => {
  let org: Record<string, unknown>;
  let salvou: boolean;
  let prorrogou: boolean;
  let banco: BancoFalso;
  const responder = (c: Cadeia): Resposta => {
    if (c.tabela === "cobranca_assinaturas" && operacao(c) === "update") return { data: prorrogou ? { organization_id: "org" } : null };
    if (c.tabela === "cobranca_assinaturas") return { data: [{ organization_id: "org" }] };
    if (operacao(c) === "update") return { data: salvou ? { id: "org" } : null };
    return { data: org };
  };
  const cliente = () => ({ ...banco.cliente, auth: { admin: { getUserById: h.getUserById } } }) as never;

  beforeEach(() => {
    vi.clearAllMocks();
    salvou = true;
    prorrogou = true;
    org = {
      id: "org", status: "active", suspended_kind: null, created_at: em(-24).toISOString(), created_by: "11111111-1111-4111-8111-111111111111", locale: "es", timezone: "America/Asuncion",
      settings: { provisioning: { integration: "site" } }, cobranca_assinaturas: { estado: "trial", trial_ate: em(13 * 24).toISOString() },
    };
    banco = bancoFalso(responder);
    h.config.mockResolvedValue({ emails: true, funilId: null, diasExtras: 0 });
    h.fatos.mockResolvedValue({ canais: [], agentePublicado: false });
    h.getUserById.mockResolvedValue({ data: { user: { id: "11111111-1111-4111-8111-111111111111", email: "ana@loja.test", user_metadata: { full_name: "ANA PÉREZ" }, last_sign_in_at: null, app_metadata: { senha_pendente: true } } }, error: null });
    h.email.mockResolvedValue({ ok: true });
    h.ajuda.mockResolvedValue(null);
    h.funil.mockResolvedValue({ movidos: 2, falhas: 0 });
    h.desistiram.mockResolvedValue(new Set());
  });
  const escritas = () => banco.cadeias.filter((c) => operacao(c) === "update");

  describe("o aviso de que a conta vai ser apagada", () => {
    const parada = () => s({ status: "suspended", suspendedKind: "cobranca", suspensaEm: em(-23 * 24), senhaPendente: true });
    const avisar = () => avisarQueVaiApagar(cliente(), parada(), em(-23 * 24), em(7 * 24), AGORA);

    it("⭐ diz a data e o botão abre o WhatsApp de quem vende", async () => {
      h.ajuda.mockResolvedValue("595974000111");
      expect(await avisar()).toBe(true);
      const e = h.email.mock.calls[0]![0];
      expect(e.subject).toContain("Su cuenta se borrará el 31 de diciembre");
      expect(e.text).toContain("https://wa.me/595974000111?text=");
      expect(e.text).toContain("Quiero conservar mi cuenta");
      expect(e.text).not.toContain("{");
    });

    it("⭐ o e-mail não saiu: a marca é desfeita, porque é ela que autoriza apagar", async () => {
      h.email.mockResolvedValue({ ok: false });
      const antes = org.settings;
      const original = responder;
      banco = bancoFalso((c) => {
        if (operacao(c) === "update") org = { ...org, settings: (argumentos(c, "update")![0] as { settings: Record<string, unknown> }).settings };
        return original(c);
      });
      expect(await avisar()).toBe(false);
      expect(escritas()).toHaveLength(2);
      expect(org.settings).toEqual({ ...(antes as object), ajuda_do_teste: {} });
    });

    it("⭐ a marca de antes de a pessoa voltar não segura o aviso novo; a de agora segura", async () => {
      org.settings = { ajuda_do_teste: { apagar: em(-40 * 24).toISOString() } };
      expect(await avisar()).toBe(true);
      org.settings = { ajuda_do_teste: { apagar: em(-2).toISOString() } };
      expect(await avisar()).toBe(false);
    });
  });

  it("⭐ as três chaves desligadas: nem lê o banco", async () => {
    h.config.mockResolvedValue({ emails: false, funilId: null, diasExtras: 0 });
    expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 0, prorrogados: 0, falhas: 0 });
    expect(banco.cadeias).toHaveLength(0);
  });

  it("marca antes de mandar, sem perder o resto das configurações", async () => {
    h.email.mockImplementation(async () => {
      expect(escritas()).toHaveLength(1);
      return { ok: true };
    });
    expect((await recuperarTestes(cliente(), AGORA)).ajudas).toBe(1);
    expect(argumentos(escritas()[0]!, "update")![0]).toEqual({ settings: { provisioning: { integration: "site" }, ajuda_do_teste: { entrar: AGORA.toISOString() } } });
    expect(h.email.mock.calls[0]![0]).toMatchObject({ to: "ana@loja.test", fromName: "Chatea" });
    expect(h.email.mock.calls[0]![0].text).toContain("Hola, Ana. Su cuenta en Chatea está lista");
    expect(h.email.mock.calls[0]![0].text).toContain("/auth/confirm?type=primeiro_acesso&token_hash=");
  });

  it("o WhatsApp de ajuda vai no rodapé só quando existe", async () => {
    await recuperarTestes(cliente(), AGORA);
    expect(h.email.mock.calls[0]![0].text).not.toContain("wa.me");
    h.ajuda.mockResolvedValue("595974000111");
    await recuperarTestes(cliente(), AGORA);
    expect(h.email.mock.calls[1]![0].text).toContain("Escríbanos por WhatsApp: https://wa.me/595974000111");
  });

  it("⭐ quem o funil deu por perdido não recebe e-mail; quem segue no funil recebe", async () => {
    h.config.mockResolvedValue({ emails: true, funilId: "funil", diasExtras: 0 });
    h.desistiram.mockResolvedValue(new Set(["org"]));
    expect((await recuperarTestes(cliente(), AGORA)).ajudas).toBe(0);
    expect(h.email).not.toHaveBeenCalled();
    h.desistiram.mockResolvedValue(new Set(["outra"]));
    expect((await recuperarTestes(cliente(), AGORA)).ajudas).toBe(1);
  });

  it("⭐ sem conseguir ler quem desistiu, não escreve a ninguém nesta rodada, e o funil segue", async () => {
    h.config.mockResolvedValue({ emails: true, funilId: "funil", diasExtras: 0 });
    h.desistiram.mockRejectedValue(new Error("banco"));
    expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 2, prorrogados: 0, falhas: 1 });
    expect(h.email).not.toHaveBeenCalled();
  });

  it("⭐ outra rodada marcou primeiro: não manda em dobro", async () => {
    salvou = false;
    expect((await recuperarTestes(cliente(), AGORA)).ajudas).toBe(0);
    expect(h.email).not.toHaveBeenCalled();
  });

  it("⭐ entrou pelo link e ainda não criou a senha: entrou, e a senha segue pendente", async () => {
    h.getUserById.mockResolvedValue({ data: { user: { id: "u", email: "a@b.test", last_sign_in_at: em(-2).toISOString(), app_metadata: { senha_pendente: true } } }, error: null });
    expect(await lerSituacaoDoTeste(cliente(), "org")).toMatchObject({ entrou: true, senhaPendente: true });
  });

  it("⭐ fatos ilegíveis não viram \"falta conectar\"", async () => {
    h.fatos.mockResolvedValue(null);
    expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 0, prorrogados: 0, falhas: 0 });
    expect(h.email).not.toHaveBeenCalled();
  });

  it("número em modo de teste ou agente em rascunho não é atender", async () => {
    h.fatos.mockResolvedValue({ canais: [{ utilizavel: true, aberto: false }], agentePublicado: true });
    expect(await lerSituacaoDoTeste(cliente(), "org")).toMatchObject({ conectou: true, atendendo: false });
    h.fatos.mockResolvedValue({ canais: [{ utilizavel: true, aberto: true }], agentePublicado: true });
    expect(await lerSituacaoDoTeste(cliente(), "org")).toMatchObject({ atendendo: true });
  });

  it("o funil roda com os e-mails desligados, e a falha dele não apaga a contagem", async () => {
    h.config.mockResolvedValue({ emails: false, funilId: "funil", diasExtras: 0 });
    expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 2, prorrogados: 0, falhas: 0 });
    h.funil.mockRejectedValue(new Error("banco"));
    expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 0, prorrogados: 0, falhas: 1 });
  });

  it("⭐ quem pulou tudo não \"só falta terminar\": falta conectar", async () => {
    h.getUserById.mockResolvedValue({ data: { user: { id: "u", email: "a@b.test", last_sign_in_at: em(-2).toISOString(), app_metadata: {} } }, error: null });
    org.onboarding_state = {
      welcome: { accepted_at: "x", timezone: "America/Bogota", display_name: "Mela", o_que_faz: "Trabajo" }, whatsapp: { status: "skipped", skipped: true },
      ai: { agent_id: "", prompt_template: "skipped", skipped: true }, teste: { skipped: true }, funil: { skipped: true }, team: { invites_sent: 0, skipped: true },
    };
    expect((await lerSituacaoDoTeste(cliente(), "org"))?.falta).toBe("Conectar o WhatsApp");
  });

  describe("dias a mais", () => {
    beforeEach(() => {
      h.config.mockResolvedValue({ emails: true, funilId: "funil", diasExtras: 7 });
      org.cobranca_assinaturas = { estado: "trial", trial_ate: "2026-12-25T14:00:00.123456+00:00" };
    });
    const doPrazo = () => escritas().filter((c) => c.tabela === "cobranca_assinaturas");

    it("⭐ último dia sem conectar: ganha os dias, o aviso do fim volta a valer, recebe o e-mail e o funil vê a data nova", async () => {
      expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 1, etapas: 2, prorrogados: 1, falhas: 0 });
      expect(argumentos(doPrazo()[0]!, "update")![0]).toMatchObject({ trial_ate: "2027-01-01T14:00:00.123Z", ultimo_aviso: null, ultimo_aviso_em: null });
      // O banco guarda microssegundos: igualdade exata com a data lida em JS nunca casaria.
      expect(valorDoFiltro(doPrazo()[0]!, "gte", "trial_ate")).toBe("2026-12-25T14:00:00.123Z");
      expect(valorDoFiltro(doPrazo()[0]!, "lt", "trial_ate")).toBe("2026-12-25T14:00:00.124Z");
      expect(h.email).toHaveBeenCalledTimes(1);
      expect(h.email.mock.calls[0]![0].subject).toBe("Su prueba gratis ahora va hasta el 1 de enero — Chatea");
      expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.prazo_concedido", organizationId: "org", actorUserId: null }));
      const lida = await (h.funil.mock.calls[0]![2] as (id: string) => Promise<SituacaoDoTeste>)("org");
      expect(lida).toMatchObject({ trialAte: new Date("2027-01-01T14:00:00.123Z"), enviadas: { mais_dias: AGORA.toISOString() } });
    });

    it("⭐ quem já deixou o cartão fica de fora: a data da cobrança é do provedor", async () => {
      await recuperarTestes(cliente(), AGORA);
      for (const c of banco.cadeias.filter((x) => x.tabela === "cobranca_assinaturas" && valorDoFiltro(x, "gt", "trial_ate"))) {
        expect(valorDoFiltro(c, "eq", "assinaturas_vivas")).toBe(0);
      }
      expect(valorDoFiltro(doPrazo()[0]!, "eq", "assinaturas_vivas")).toBe(0);
    });

    it("⭐ outra rodada mexeu na data primeiro: nem marca, nem escreve, nem conta", async () => {
      prorrogou = false;
      expect(await recuperarTestes(cliente(), AGORA)).toMatchObject({ ajudas: 0, prorrogados: 0 });
      expect(h.email).not.toHaveBeenCalled();
      expect(h.audit).not.toHaveBeenCalled();
    });

    it("com os e-mails desligados os dias valem do mesmo jeito", async () => {
      h.config.mockResolvedValue({ emails: false, funilId: null, diasExtras: 7 });
      expect(await recuperarTestes(cliente(), AGORA)).toEqual({ ajudas: 0, etapas: 0, prorrogados: 1, falhas: 0 });
      expect(h.email).not.toHaveBeenCalled();
    });

    it("quem já criou a senha vai direto ao CRM, não ao link que cria a senha", async () => {
      h.getUserById.mockResolvedValue({ data: { user: { id: "u", email: "a@b.test", last_sign_in_at: em(-2).toISOString(), app_metadata: {} } }, error: null });
      await recuperarTestes(cliente(), AGORA);
      expect(h.email.mock.calls[0]![0].text).toContain("https://app.exemplo.com/app");
      expect(h.email.mock.calls[0]![0].text).not.toContain("token_hash");
    });
  });
});
