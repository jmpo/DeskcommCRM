/**
 * RECUPERAR QUEM PAROU NO MEIO DO TESTE GRÁTIS (fork) — roda no cron horário da
 * cobrança. São três tarefas independentes, cada uma com sua chave em
 * /admin/cobranca › Régua, e as três nascem desligadas:
 *
 *  1. E-MAILS DE AJUDA: até três por obstáculo, em dias diferentes, com o botão do passo que falta. Param
 *     sozinhos quando o atendente está no ar e nos 3 últimos dias, em que quem fala
 *     é a régua (`trial_acabando`);
 *  2. O FUNIL DE QUEM VENDE (`funil-do-teste.ts`): o negócio de cada pessoa anda
 *     sozinho conforme ela avança;
 *  3. DIAS A MAIS: quem chega ao último dia sem ter conectado o WhatsApp não testou nada,
 *     e quase não custou. Ganha os dias que a tela disser, uma vez só.
 *
 * As três leem a MESMA situação, tirada de fatos do banco (entrou, tem número,
 * publicou o agente) e nunca do passo em que o assistente de início ficou: a pessoa
 * pode ter pulado o assistente e estar atendendo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

import { audit } from "@/lib/audit";
import { linkDoPrimeiroAcesso, senhaPendente } from "@/lib/auth/primeiro-acesso";
import { marcaDaSaida } from "@/lib/branding/saida";
import { sendEmail } from "@/lib/email/roteador";
import { buildEmailDaCobranca } from "@/lib/email/templates/cobranca";
import { preencher } from "@/lib/email/templates/texto";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma, type Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import { ajudaDeQuemComeca } from "@/lib/onboarding/ajuda";
import { linkDeAjuda } from "@/lib/onboarding/link-de-ajuda";
import { lerFatosDaGuia } from "@/lib/onboarding/guia-de-inicio";
import { faltaTreinar, ondeParou } from "@/lib/onboarding/onde-parou";
import { primeiroNome } from "@/lib/onboarding/primeiro-nome";
import { ehOperante } from "@/lib/organizacao/operante";
import { onboardingStateSchema } from "@/lib/schemas/onboarding";
import type { createAdminClient } from "@/lib/supabase/admin";

import { recuperacaoDoTeste } from "./configuracao";
import { acompanharNoFunil, contasQueDesistiram } from "./funil-do-teste";
import { formatadorDeData } from "./fuso";
import type { EstadoDaAssinatura } from "./vocabulario";

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;
/** Não chega a 24 h: a rodada é horária, e o segundo dia começa na mesma hora do primeiro. */
const ESPERA_ENTRE_EMAILS_MS = 20 * HORA_MS;
const SEGUNDO_CONVITE_MS = 3 * DIA_MS;
/** O último e-mail oferece fazer junto: depois de uma semana, e nunca colado no anterior. */
const FAZER_JUNTO_MS = 7 * DIA_MS;
/** Nos últimos dias a régua já manda o aviso do fim do teste. */
const SILENCIO_ANTES_DO_FIM_MS = 3 * DIA_MS;
const PRIMEIRA_HORA = 9;
const ULTIMA_HORA = 19;
// ponytail: teto por rodada; com mais de 500 testes ao mesmo tempo, paginar como `rodada.ts`.
const TESTES_POR_RODADA = 500;

export type AjudaDoTeste = "entrar" | "entrar_de_novo" | "treinar" | "conectar" | "conectar_de_novo" | "publicar" | "juntos" | "mais_dias" | "apagar";

export interface SituacaoDoTeste {
  readonly organizationId: string;
  readonly status: string;
  readonly suspendedKind: string | null;
  readonly suspensaEm: Date | null;
  readonly ultimoAcesso: Date | null;
  readonly estado: EstadoDaAssinatura;
  readonly criadaEm: Date;
  readonly trialAte: Date | null;
  readonly idioma: Idioma;
  readonly fuso: string | null;
  readonly dono: { id: string; email: string | null } | null;
  /** Primeiro nome de quem se cadastrou, para a saudação; `null` = o e-mail sai sem ela. */
  readonly nome: string | null;
  readonly entrou: boolean;
  /** Ainda não criou a senha: os botões dos e-mails levam o link que a faz entrar sem ela. */
  readonly senhaPendente: boolean;
  readonly conectou: boolean;
  readonly atendendo: boolean;
  /** O passo que falta (`lib/onboarding/onde-parou.ts`), em português; `null` = já atende. */
  readonly falta: string | null;
  /** Quando cada ajuda saiu — `organizations.settings.ajuda_do_teste`. */
  readonly enviadas: Partial<Record<AjudaDoTeste, string>>;
}

function horaLocal(agora: Date, fuso: string | null): number {
  return Number(formatadorDeData("pt-BR", fuso, { hour: "2-digit", hourCycle: "h23" }).format(agora).replace(/\D/g, ""));
}

/** O e-mail que cabe agora, ou `null`. Pura: quem envia e grava é `mandarAjuda`. */
export function ajudaQueCabe(s: SituacaoDoTeste, agora: Date): AjudaDoTeste | null {
  const t = agora.getTime();
  if (s.estado !== "trial" || !ehOperante(s.status) || !s.dono?.email || s.atendendo) return null;
  if (s.trialAte === null || s.trialAte.getTime() - t <= SILENCIO_ANTES_DO_FIM_MS) return null;
  const hora = horaLocal(agora, s.fuso);
  if (hora < PRIMEIRA_HORA || hora >= ULTIMA_HORA) return null;
  const idade = t - s.criadaEm.getTime();
  const ultima = Math.max(0, ...Object.values(s.enviadas).map((v) => Date.parse(v) || 0));
  if (Math.min(idade, t - ultima) < ESPERA_ENTRE_EMAILS_MS) return null;

  const primeira: AjudaDoTeste = !s.entrou ? "entrar" : s.conectou ? "publicar" : faltaTreinar(s.falta) ? "treinar" : "conectar";
  if (!s.enviadas[primeira]) return primeira;
  if (primeira === "entrar" && !s.enviadas.entrar_de_novo) return idade >= SEGUNDO_CONVITE_MS ? "entrar_de_novo" : null;
  if (primeira === "conectar" && !s.enviadas.conectar_de_novo) {
    return t - Date.parse(s.enviadas.conectar!) >= SEGUNDO_CONVITE_MS ? "conectar_de_novo" : null;
  }
  return !s.enviadas.juntos && idade >= FAZER_JUNTO_MS && t - ultima >= SEGUNDO_CONVITE_MS ? "juntos" : null;
}

/** No último dia do teste, quem ainda não conectou o WhatsApp ganha mais dias. Uma vez só. */
export function cabemMaisDias(s: SituacaoDoTeste, agora: Date): boolean {
  if (s.estado !== "trial" || !ehOperante(s.status) || s.conectou || s.trialAte === null || s.enviadas.mais_dias) return false;
  const resta = s.trialAte.getTime() - agora.getTime();
  return resta > 0 && resta <= DIA_MS;
}

export function textoDaAjuda(
  ajuda: AjudaDoTeste,
  o: { idioma: Idioma; marca: string; ate: string; linkDeEntrada: string; nome?: string | null; falta?: string | null },
): { titulo: string; corpo: string; botao: { rotulo: string; href: string } } {
  const texto = textoSemSaudacao(ajuda, o);
  return o.nome ? { ...texto, corpo: `${preencher(traduzir("Olá, {nome}.", o.idioma), { nome: o.nome })} ${texto.corpo}` } : texto;
}

function textoSemSaudacao(
  ajuda: AjudaDoTeste,
  o: Parameters<typeof textoDaAjuda>[1],
): ReturnType<typeof textoDaAjuda> {
  const passo = traduzir(o.falta ?? "Ligar o atendente", o.idioma);
  const t = (s: string) =>
    preencher(traduzir(s, o.idioma), { marca: o.marca, data: o.ate, passo: passo.charAt(0).toLocaleLowerCase(o.idioma) + passo.slice(1) });
  switch (ajuda) {
    case "entrar":
      return {
        titulo: t("Veja o seu assistente responder"),
        corpo: t(
          "Sua conta no {marca} está pronta e o teste grátis vai até {data}. Entre com um toque, sem criar senha: conte o que você vende e o seu assistente responde na hora, na tela.",
        ),
        botao: { rotulo: t("Entrar na minha conta"), href: o.linkDeEntrada },
      };
    case "entrar_de_novo":
      return {
        titulo: t("Seu teste grátis vai até {data}"),
        corpo: t(
          "Você abriu uma conta no {marca} e ainda não entrou. Para começar não precisa de cartão nem de senha. São dois passos: contar o que você vende e ver o seu assistente responder.",
        ),
        botao: { rotulo: t("Entrar na minha conta"), href: o.linkDeEntrada },
      };
    case "conectar":
      return {
        titulo: t("Falta pouco para o seu atendente responder"),
        corpo: t(
          "Sua conta guardou o passo em que você parou. Primeiro você conversa com o atendente na tela, sem conectar nada. Depois conecta o WhatsApp com um código no celular, em uns 2 minutos, e ele só responde aos seus clientes quando você liberar.",
        ),
        botao: { rotulo: t("Continuar de onde parei"), href: o.linkDeEntrada },
      };
    case "treinar":
      return {
        titulo: t("Conte o que o seu negócio vende"),
        corpo: t(
          "Conte o que você vende, quanto custa e em que horário atende. Com isso preparamos o seu atendente, e você conversa com ele na tela para ver como responde, sem conectar o seu WhatsApp.",
        ),
        botao: { rotulo: t("Continuar de onde parei"), href: o.linkDeEntrada },
      };
    case "conectar_de_novo":
      return {
        titulo: t("O que faltou para conectar o seu WhatsApp?"),
        corpo: t(
          "Há dois jeitos: com um código no celular ou com a sua conta do Facebook, pela API oficial da Meta. Com o código, o seu WhatsApp continua funcionando no celular como sempre. O atendente só responde aos seus clientes quando você liberar. Se travou em alguma tela, escreva para a gente e fazemos juntos.",
        ),
        botao: { rotulo: t("Conectar meu WhatsApp"), href: o.linkDeEntrada },
      };
    case "juntos":
      return {
        titulo: t("Vamos fazer juntos?"),
        corpo: t(
          "Seu teste grátis vai até {data} e falta um passo: {passo}. Escreva para a gente no WhatsApp e terminamos com você, ou continue de onde parou.",
        ),
        botao: { rotulo: t("Continuar de onde parei"), href: o.linkDeEntrada },
      };
    case "mais_dias":
      return {
        titulo: t("Seu teste grátis agora vai até {data}"),
        corpo: t(
          "Seu teste estava para terminar e o seu WhatsApp ainda não está conectado, então demos mais dias, sem cartão. Falta pouco: a conta guardou o passo em que você parou, e se preferir a gente faz com você.",
        ),
        botao: { rotulo: t("Continuar de onde parei"), href: o.linkDeEntrada },
      };
    case "apagar":
      return {
        titulo: t("Sua conta será apagada em {data}"),
        corpo: t(
          "Seu teste grátis do {marca} terminou e a conta ficou parada. Em {data} vamos apagar o que ela guarda: a configuração, o atendente e as conversas. Se quiser continuar, toque no botão antes dessa data e retomamos com você.",
        ),
        botao: { rotulo: t("Quero manter a minha conta"), href: o.linkDeEntrada },
      };
    case "publicar":
      return {
        titulo: t("Seu WhatsApp está conectado. Falta ligar o atendente"),
        corpo: t(
          "Por enquanto as mensagens chegam, mas o seu assistente não responde a ninguém. Entre e toque em «Ative as respostas»: dá para testar primeiro com outro celular, e você decide quando ele começa a falar com os clientes.",
        ),
        botao: { rotulo: t("Ver o que falta"), href: o.linkDeEntrada },
      };
  }
}

type LinhaDaOrg = {
  id: string;
  status: string;
  suspended_kind: string | null;
  suspended_at?: string | null;
  created_at: string;
  created_by: string | null;
  locale: string | null;
  timezone: string | null;
  settings: Record<string, unknown> | null;
  onboarded_at: string | null;
  onboarding_state: unknown;
  cobranca_assinaturas: { estado: EstadoDaAssinatura; trial_ate: string | null } | { estado: EstadoDaAssinatura; trial_ate: string | null }[] | null;
};

/** A situação de UMA empresa; `null` quando ela não tem assinatura (isenta) ou algo não deu para ler. */
export async function lerSituacaoDoTeste(admin: SupabaseClient, orgId: string): Promise<SituacaoDoTeste | null> {
  const { data, error } = await admin
    .from("organizations")
    .select("id, status, suspended_kind, suspended_at, created_at, created_by, locale, timezone, settings, onboarded_at, onboarding_state, cobranca_assinaturas(estado, trial_ate)")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw new Error(`teste grátis: empresa ilegível (${error.code ?? "sem_codigo"})`);
  const org = data as LinhaDaOrg | null;
  const assinatura = Array.isArray(org?.cobranca_assinaturas) ? org.cobranca_assinaturas[0] : org?.cobranca_assinaturas;
  if (!org || !assinatura) return null;
  const [fatos, dono] = await Promise.all([
    lerFatosDaGuia(admin, orgId),
    org.created_by ? admin.auth.admin.getUserById(org.created_by) : null,
  ]);
  // "Não consegui ler" não é "não fez": afirmar que falta conectar a quem já atende é pior que calar.
  if (!fatos || dono?.error) return null;
  const pessoa = dono?.data.user ?? null;
  const conectados = fatos.canais.filter((c) => c.utilizavel);
  const situacao = {
    // O link do primeiro acesso já é entrar: a senha é o último passo da guia, não a porta.
    entrou: Boolean(pessoa?.last_sign_in_at),
    conectou: conectados.length > 0,
    atendendo: fatos.agentePublicado && conectados.some((c) => c.aberto),
  };
  const inicio = onboardingStateSchema.safeParse(org.onboarding_state ?? {});
  return {
    organizationId: orgId,
    status: org.status,
    suspendedKind: org.suspended_kind,
    suspensaEm: org.suspended_at ? new Date(org.suspended_at) : null,
    ultimoAcesso: pessoa?.last_sign_in_at ? new Date(pessoa.last_sign_in_at) : null,
    estado: assinatura.estado,
    criadaEm: new Date(org.created_at),
    trialAte: assinatura.trial_ate ? new Date(assinatura.trial_ate) : null,
    idioma: normalizarIdioma(org.locale),
    fuso: org.timezone,
    dono: pessoa ? { id: pessoa.id, email: pessoa.email ?? null } : null,
    nome: primeiroNome(pessoa?.user_metadata?.full_name),
    senhaPendente: senhaPendente(pessoa),
    ...situacao,
    falta: ondeParou(inicio.success ? inicio.data : {}, { lojaLigada: env.NUVEMSHOP_ENABLED, curto: true }, { terminou: org.onboarded_at != null, fatos: situacao }),
    enviadas: (org.settings?.ajuda_do_teste as SituacaoDoTeste["enviadas"] | undefined) ?? {},
  };
}

/**
 * Marca ANTES de enviar, com trava otimista: duas rodadas ao mesmo tempo mandam um
 * só. Se o e-mail não sair, a marca fica — e-mail em dobro é pior que e-mail a menos,
 * e o WhatsApp da pessoa segue o caminho dele.
 */
async function marcarEnvio(admin: ReturnType<typeof createAdminClient>, orgId: string, ajuda: AjudaDoTeste, agora: Date, valeDesde?: Date): Promise<boolean> {
  const { data, error } = await admin.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  if (error || !data) return false;
  const atual = (data.settings ?? {}) as Record<string, unknown>;
  const enviadas = (atual.ajuda_do_teste ?? {}) as SituacaoDoTeste["enviadas"];
  // `valeDesde`: a marca de um prazo que já não vale (a pessoa voltou a entrar) não segura o aviso novo.
  if (enviadas[ajuda] && !(valeDesde && Date.parse(enviadas[ajuda]) < valeDesde.getTime())) return false;
  const { data: salva, error: escrita } = await admin
    .from("organizations")
    .update({ settings: { ...atual, ajuda_do_teste: { ...enviadas, [ajuda]: agora.toISOString() } } })
    .eq("id", orgId)
    .eq("settings", JSON.stringify(atual))
    .select("id")
    .maybeSingle();
  return !escrita && Boolean(salva);
}

/**
 * O prazo primeiro, a marca depois: se a marca falhar, o pior é a pessoa ganhar os dias outra vez;
 * na ordem contrária, ficaria marcada sem ter ganhado. A trava é a data que foi lida (numa faixa de
 * 1 ms: o banco guarda microssegundos, e a igualdade exata nunca casaria). Quem já deixou o cartão
 * fica de fora: a data da cobrança é do provedor, não nossa.
 */
async function darMaisDias(admin: SupabaseClient, s: SituacaoDoTeste, dias: number, agora: Date): Promise<Date | null> {
  const de = s.trialAte;
  if (!de) return null;
  const ate = new Date(de.getTime() + dias * DIA_MS);
  const { data, error } = await admin
    .from("cobranca_assinaturas")
    // `ultimo_aviso` volta a nulo para o aviso de fim do teste valer também para a data nova (`regua.ts`).
    .update({ trial_ate: ate.toISOString(), ultimo_aviso: null, ultimo_aviso_em: null, updated_at: agora.toISOString() })
    .eq("organization_id", s.organizationId)
    .eq("estado", "trial")
    .eq("assinaturas_vivas", 0)
    .gte("trial_ate", de.toISOString())
    .lt("trial_ate", new Date(de.getTime() + 1).toISOString())
    .select("organization_id")
    .maybeSingle();
  if (error) throw new Error(`teste grátis: dias a mais não gravados (${error.code ?? "sem_codigo"})`);
  if (!data) return null;
  await marcarEnvio(admin, s.organizationId, "mais_dias", agora);
  void audit({
    action: "cobranca.prazo_concedido",
    actorUserId: null,
    bypassedRls: true,
    organizationId: s.organizationId,
    resourceType: "cobranca_assinatura",
    resourceId: s.organizationId,
    requestId: randomUUID(),
    metadata: { motivo: "teste_sem_conectar", dias, ate: ate.toISOString() },
  });
  return ate;
}

async function mandarAjuda(admin: SupabaseClient, s: SituacaoDoTeste, ajuda: AjudaDoTeste, agora: Date): Promise<boolean> {
  if (!s.dono?.email || !s.trialAte || !(await marcarEnvio(admin, s.organizationId, ajuda, agora))) return false;
  return escreverPara(s, ajuda, agora);
}

/**
 * O aviso de que a conta vai ser apagada. Aqui a marca é também a PERMISSÃO para apagar dias depois
 * (`prazo-de-exclusao.ts`): se o e-mail não saiu, ela é desfeita e a próxima rodada tenta de novo.
 */
export async function avisarQueVaiApagar(admin: ReturnType<typeof createAdminClient>, s: SituacaoDoTeste, valeDesde: Date, excluiEm: Date, agora: Date): Promise<boolean> {
  const hora = horaLocal(agora, s.fuso);
  if (!s.dono?.email || hora < PRIMEIRA_HORA || hora >= ULTIMA_HORA) return false;
  if (!(await marcarEnvio(admin, s.organizationId, "apagar", agora, valeDesde))) return false;
  if (await escreverPara(s, "apagar", agora, excluiEm)) return true;
  await desmarcarEnvio(admin, s.organizationId, "apagar", agora);
  return false;
}

async function desmarcarEnvio(admin: ReturnType<typeof createAdminClient>, orgId: string, ajuda: AjudaDoTeste, marcadaEm: Date): Promise<void> {
  const { data } = await admin.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  const atual = (data?.settings ?? {}) as Record<string, unknown>;
  const { [ajuda]: marca, ...resto } = (atual.ajuda_do_teste ?? {}) as Record<string, string>;
  const { error } =
    marca === marcadaEm.toISOString()
      ? await admin.from("organizations").update({ settings: { ...atual, ajuda_do_teste: resto } }).eq("id", orgId).eq("settings", JSON.stringify(atual))
      : { error: { code: "marca_mudou" } };
  if (error) logger.error("cobranca.aviso_de_exclusao_sem_desfazer", { organization_id: orgId, erro: error.code ?? "sem_codigo" });
}

async function escreverPara(s: SituacaoDoTeste, ajuda: AjudaDoTeste, agora: Date, ate: Date | null = s.trialAte): Promise<boolean> {
  const { dono } = s;
  if (!dono?.email || !ate) return false;
  const marca = await marcaDaSaida(s.organizationId, { semMemo: true });
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const ajudaNoWhatsApp = await ajudaDeQuemComeca();
  const apagar = ajuda === "apagar";
  const texto = textoDaAjuda(ajuda, {
    idioma: s.idioma,
    marca: marca.nome,
    ate: formatadorDeData(s.idioma, s.fuso, { day: "numeric", month: "long" }).format(ate),
    // Quem já criou a senha entra pela porta de sempre: o link de primeiro acesso não abre mais nada.
    // No aviso de exclusão a conta está suspensa: entrar não resolve, falar com quem vende sim.
    linkDeEntrada:
      apagar && ajudaNoWhatsApp
        ? linkDeAjuda(ajudaNoWhatsApp, preencher(traduzir("Olá! Quero manter a minha conta no {marca}.", s.idioma), { marca: marca.nome }))
        : s.senhaPendente
          ? linkDoPrimeiroAcesso(dono.id, agora.getTime())
          : `${base}/app/primeiros-passos`,
    nome: s.nome,
    falta: s.falta,
  });
  const convite = ajudaNoWhatsApp && !apagar
    ? `${traduzir("Prefere ajuda? Escreva para a gente no WhatsApp: {link}", s.idioma).replace("{link}", `https://wa.me/${ajudaNoWhatsApp}`)} · `
    : "";
  const rodape =
    convite +
    traduzir(
      apagar
        ? "Você recebe este aviso porque abriu um teste grátis. Se não quiser continuar, não precisa fazer nada."
        : "Você recebe esta ajuda porque abriu um teste grátis. Ela para quando o seu atendente começa a responder.",
      s.idioma,
    );
  const { subject, html, text } = buildEmailDaCobranca({ ...texto, marca, idioma: s.idioma, rodape });
  const r = await sendEmail({
    to: dono.email,
    subject,
    html,
    text,
    fromName: marca.nome,
    tags: [{ name: "kind", value: "ajuda_do_teste" }, { name: "org", value: s.organizationId }],
  });
  if (!r.ok) logger.warn("cobranca.ajuda_do_teste_nao_saiu", { organization_id: s.organizationId, ajuda, erro: r.error ?? "desconhecido" });
  return r.ok;
}

export async function recuperarTestes(admin: SupabaseClient, agora = new Date()): Promise<{ ajudas: number; etapas: number; prorrogados: number; falhas: number }> {
  const resumo = { ajudas: 0, etapas: 0, prorrogados: 0, falhas: 0 };
  const { emails, funilId, diasExtras } = await recuperacaoDoTeste();
  if (!emails && funilId === null && diasExtras === 0) return resumo;

  const lidas = new Map<string, Promise<SituacaoDoTeste | null>>();
  const ler = (orgId: string) => {
    const ja = lidas.get(orgId) ?? lerSituacaoDoTeste(admin, orgId);
    lidas.set(orgId, ja);
    return ja;
  };
  const falhou = (orgId: string | null, e: unknown) => {
    resumo.falhas += 1;
    logger.error("cobranca.recuperacao_falhou", { organization_id: orgId, erro: e instanceof Error ? e.message : "desconhecido" });
  };

  // Quem o funil deu por perdido não recebe e-mail. Sem conseguir ler, a rodada não escreve a ninguém: a próxima tenta de novo.
  let desistiram = new Set<string>();
  let podeEscrever = emails;
  if (emails && funilId !== null) {
    try {
      desistiram = await contasQueDesistiram(admin, funilId, agora);
    } catch (e) {
      podeEscrever = false;
      falhou(null, e);
    }
  }
  if (podeEscrever) {
    const { data, error } = await admin
      .from("cobranca_assinaturas")
      .select("organization_id")
      .eq("estado", "trial")
      .gte("trial_ate", new Date(agora.getTime() + SILENCIO_ANTES_DO_FIM_MS).toISOString())
      .order("trial_ate", { ascending: false })
      .limit(TESTES_POR_RODADA);
    if (error) falhou(null, new Error(`testes ilegíveis (${error.code ?? "sem_codigo"})`));
    for (const { organization_id: orgId } of (data ?? []) as { organization_id: string }[]) {
      if (desistiram.has(orgId)) continue;
      try {
        const s = await ler(orgId);
        const ajuda = s && ajudaQueCabe(s, agora);
        if (ajuda && (await mandarAjuda(admin, s, ajuda, agora))) resumo.ajudas += 1;
      } catch (e) {
        falhou(orgId, e);
      }
    }
  }
  if (diasExtras > 0) {
    const { data, error } = await admin
      .from("cobranca_assinaturas")
      .select("organization_id")
      .eq("estado", "trial")
      .eq("assinaturas_vivas", 0)
      .gt("trial_ate", agora.toISOString())
      .lte("trial_ate", new Date(agora.getTime() + DIA_MS).toISOString())
      .limit(TESTES_POR_RODADA);
    if (error) falhou(null, new Error(`testes no fim ilegíveis (${error.code ?? "sem_codigo"})`));
    for (const { organization_id: orgId } of (data ?? []) as { organization_id: string }[]) {
      try {
        const s = await ler(orgId);
        const ate = s && cabemMaisDias(s, agora) ? await darMaisDias(admin, s, diasExtras, agora) : null;
        if (!s || !ate) continue;
        resumo.prorrogados += 1;
        // O funil, logo abaixo, já vê a data nova.
        const depois = { ...s, trialAte: ate, enviadas: { ...s.enviadas, mais_dias: agora.toISOString() } };
        lidas.set(orgId, Promise.resolve(depois));
        if (podeEscrever && !desistiram.has(orgId) && (await escreverPara(depois, "mais_dias", agora))) resumo.ajudas += 1;
      } catch (e) {
        falhou(orgId, e);
      }
    }
  }
  if (funilId !== null) {
    try {
      const r = await acompanharNoFunil(admin, funilId, ler, agora);
      resumo.etapas += r.movidos;
      resumo.falhas += r.falhas;
    } catch (e) {
      falhou(null, e);
    }
  }
  return resumo;
}
