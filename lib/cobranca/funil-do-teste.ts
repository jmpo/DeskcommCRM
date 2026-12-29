/**
 * O FUNIL DE QUEM VENDE anda com o teste do cliente (fork).
 *
 * O negócio nasce no funil da empresa do dono da instalação quando a pessoa preenche
 * o formulário do site, com `cuenta_id` (ou `conta_id`) nos campos: é a empresa que o
 * formulário criou. Aqui cada negócio vai para a etapa que os FATOS dessa empresa dizem.
 *
 * ⚠️ QUAL funil é escolhido por quem administra a INSTALAÇÃO (`TESTE_GRATIS_FUNIL`), e
 * não pela presença do campo: se bastasse o campo, qualquer empresa hospedada criaria um
 * negócio com o id de outra e veria por onde ela anda.
 *
 * As etapas são achadas pelo slug, como nas pontes da agenda e do handoff: funil sem a
 * etapa correspondente só pula aquele passo. Ganho e perda saem das marcas do funil.
 *
 * O funil recebe só os campos que DECLARAR, cada um com o nome em português ou espanhol: o
 * passo que falta (`passo_que_falta`/`paso_que_falta`), até quando vai o teste
 * (`teste_ate`/`prueba_hasta`) e o dia em que ganhou mais dias (`teste_ampliado_em`/
 * `prueba_ampliada_em`) e, com a exclusão ligada, o dia em que a conta parada será apagada
 * (`conta_apagada_em`/`cuenta_se_borra_el` e, por extenso, `conta_existe_ate`/`cuenta_existe_hasta`).
 * É o que o cartão mostra e o que uma mensagem automática pode dizer.
 *
 * Só anda PARA A FRENTE. Quem o atendente pôs adiante fica onde está, e quem perdeu o
 * número conectado não volta: a etapa conta até onde a pessoa chegou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

import { moveLeadHandler, updateLeadHandler } from "@/app/api/v1/leads/_handler";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma, type Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import { ehOperante } from "@/lib/organizacao/operante";

import { recuperacaoDoTeste } from "./configuracao";
import { formatadorDeData } from "./fuso";
import { prazoDeExclusao } from "./prazo-de-exclusao";
import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const DIAS_DO_FIM_MS = 3 * 24 * 3_600_000;
// ponytail: teto por rodada; acima disto, paginar por `created_at`.
const NEGOCIOS_POR_RODADA = 500;
const CAMPOS_DO_PASSO = ["passo_que_falta", "paso_que_falta"];

/** O que o sistema escreve no negócio; `null` = não há o que dizer, e o campo fica como está. */
function oQueSeSabe(s: SituacaoDoTeste, idioma: Idioma, excluiEm: Date | null): [chaves: string[], valor: string | null][] {
  return [
    // A data em AAAA-MM-DD é a que uma mensagem automática sabe esperar; a outra, a que ela sabe escrever.
    [["conta_apagada_em", "cuenta_se_borra_el"], excluiEm?.toISOString().slice(0, 10) ?? null],
    [["conta_existe_ate", "cuenta_existe_hasta"], excluiEm ? formatadorDeData(idioma, s.fuso, { day: "numeric", month: "long" }).format(excluiEm) : null],
    [CAMPOS_DO_PASSO, traduzir(s.falta ?? "Já atende clientes", idioma)],
    [["teste_ate", "prueba_hasta"], s.trialAte && s.estado === "trial" ? formatadorDeData(idioma, s.fuso, { day: "numeric", month: "long" }).format(s.trialAte) : null],
    [["teste_ampliado_em", "prueba_ampliada_em"], s.enviadas.mais_dias?.slice(0, 10) ?? null],
  ];
}
/** O funil guarda negócio de meses atrás: depois disto o teste já se decidiu. */
const IDADE_MAXIMA_MS = 90 * 24 * 3_600_000;
const ETIQUETAS_DE_SILENCIO = ["no-escribir", "nao-escrever"];

export type PassoDoFunil = "entrou" | "conectou" | "atendendo" | "acabando" | "cliente" | "nao_seguiu";

const SLUGS: Record<Exclude<PassoDoFunil, "cliente" | "nao_seguiu">, readonly string[]> = {
  entrou: ["entrou", "entro"],
  conectou: ["whatsapp_conectado"],
  atendendo: ["atendendo", "atendiendo"],
  acabando: ["por_vencer", "acabando"],
};

export interface EtapaDoFunil {
  id: string;
  slug: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
}

/** `null` = a pessoa ainda não fez nada: o negócio fica onde nasceu. */
export function passoDoTeste(s: SituacaoDoTeste, agora: Date): PassoDoFunil | null {
  if (s.estado === "ativa") return "cliente";
  if (!ehOperante(s.status) || s.estado === "cancelada") return "nao_seguiu";
  // Venceu sem pagar: a régua ainda dá dois dias antes de suspender, e o negócio segue vivo até lá.
  if (s.estado !== "trial" || (s.trialAte !== null && s.trialAte.getTime() - agora.getTime() <= DIAS_DO_FIM_MS)) return "acabando";
  if (s.atendendo) return "atendendo";
  if (s.conectou) return "conectou";
  return s.entrou ? "entrou" : null;
}

/** A etapa a que o passo leva, ou `null` se o negócio já está nela ou adiante. */
export function etapaDoPasso(passo: PassoDoFunil, atualId: string, etapas: readonly EtapaDoFunil[]): EtapaDoFunil | null {
  const alvo = etapas.find((e) => {
    if (passo === "cliente") return e.is_won;
    if (passo === "nao_seguiu") return e.is_lost;
    return !e.is_won && !e.is_lost && SLUGS[passo].includes(e.slug.replace(/-/g, "_"));
  });
  const atual = etapas.find((e) => e.id === atualId);
  if (!alvo || !atual || alvo.id === atual.id) return null;
  // Pagou depois de o negócio ter sido dado como perdido: é cliente. O resto só anda para a frente.
  if (atual.is_won || (atual.is_lost && passo !== "cliente")) return null;
  return alvo.is_won || alvo.is_lost || alvo.position > atual.position ? alvo : null;
}

type Negocio = { id: string; stage_id: string; custom_fields: Record<string, unknown> | null };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const contaDo = (n: Pick<Negocio, "custom_fields">) => n.custom_fields?.cuenta_id ?? n.custom_fields?.conta_id;

interface Contato {
  is_blocked: boolean;
  tags: string[] | null;
  conversations?: { last_inbound_at: string | null }[] | null;
}
type NegocioComContato = Pick<Negocio, "custom_fields"> & { status: string; lost_reason: string | null; contacts: Contato | null };
const CONTATO = "contacts!crm_leads_contact_id_fkey(is_blocked, tags, conversations!conversations_contact_id_fkey(last_inbound_at))";

/** A última vez que a pessoa escreveu a quem vende. `null` = nunca. */
function ultimaMensagemDe(contato: Contato | null | undefined): Date | null {
  const datas = (contato?.conversations ?? []).map((c) => Date.parse(c.last_inbound_at ?? "")).filter((d) => !Number.isNaN(d));
  return datas.length > 0 ? new Date(Math.max(...datas)) : null;
}

/** As contas cujo negócio foi fechado como perdido: a pessoa desistiu ou pediu para não receber mais nada. */
export async function contasQueDesistiram(admin: SupabaseClient, funilId: string, agora: Date): Promise<Set<string>> {
  const perdidos = await negociosDoFunil(admin, funilId, ["lost"], agora);
  return new Set(perdidos.map(contaDo).filter((c): c is string => typeof c === "string"));
}

/**
 * O que a conversa com quem vende diz de cada conta: quem pediu para não receber mais nada e quando
 * a pessoa escreveu pela última vez.
 *
 * A conta suspensa já virou "perdida" sozinha, com o motivo `no_response` (`acompanharNoFunil`):
 * perdido, aqui, não basta. Vale o motivo que uma pessoa ou uma regra escolheu, a etiqueta que a
 * equipe põe ou o bloqueio.
 */
export async function conversaDasContas(admin: SupabaseClient, funilId: string, agora: Date): Promise<{ caladas: Set<string>; escreveuEm: Map<string, Date> }> {
  const caladas = new Set<string>();
  const escreveuEm = new Map<string, Date>();
  for (const n of await negociosDoFunil(admin, funilId, ["open", "lost"], agora)) {
    const conta = contaDo(n);
    if (typeof conta !== "string") continue;
    const pediu = n.lost_reason !== "no_response" || n.contacts?.is_blocked || n.contacts?.tags?.some((t) => ETIQUETAS_DE_SILENCIO.includes(t));
    if (n.status === "lost" && pediu) caladas.add(conta);
    const quando = ultimaMensagemDe(n.contacts);
    if (quando && quando.getTime() > (escreveuEm.get(conta)?.getTime() ?? 0)) escreveuEm.set(conta, quando);
  }
  return { caladas, escreveuEm };
}

/** Quem pediu silêncio, para a régua não mandar e-mail de cobrança. Nunca lança: na dúvida, o aviso sai. */
export async function contasCaladas(admin: SupabaseClient, agora = new Date()): Promise<Set<string>> {
  try {
    const { funilId } = await recuperacaoDoTeste();
    return funilId === null ? new Set() : (await conversaDasContas(admin, funilId, agora)).caladas;
  } catch (e) {
    logger.warn("cobranca.silencio_ilegivel", { erro: e instanceof Error ? e.message : "desconhecido" });
    return new Set();
  }
}

async function negociosDoFunil(admin: SupabaseClient, funilId: string, status: string[], agora: Date): Promise<NegocioComContato[]> {
  const { data: funil, error: erroDoFunil } = await admin.from("crm_pipelines").select("organization_id").eq("id", funilId).maybeSingle();
  if (erroDoFunil) throw new Error(`funil do teste ilegível (${erroDoFunil.code ?? "sem_codigo"})`);
  if (!funil) return [];
  const { data, error } = await admin
    .from("crm_leads")
    .select(`custom_fields, status, lost_reason, ${CONTATO}`)
    .eq("organization_id", (funil as { organization_id: string }).organization_id)
    .eq("pipeline_id", funilId)
    .in("status", status)
    .gte("created_at", new Date(agora.getTime() - IDADE_MAXIMA_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(NEGOCIOS_POR_RODADA);
  if (error) throw new Error(`negócios do teste ilegíveis (${error.code ?? "sem_codigo"})`);
  return (data ?? []) as unknown as NegocioComContato[];
}

export async function acompanharNoFunil(
  admin: SupabaseClient,
  funilId: string,
  ler: (orgId: string) => Promise<SituacaoDoTeste | null>,
  agora: Date,
): Promise<{ movidos: number; falhas: number }> {
  const resumo = { movidos: 0, falhas: 0 };
  const { data: funil, error: erroDoFunil } = await admin.from("crm_pipelines").select("organization_id, settings, organizations(locale)").eq("id", funilId).maybeSingle();
  if (erroDoFunil) throw new Error(`funil do teste ilegível (${erroDoFunil.code ?? "sem_codigo"})`);
  if (!funil) return resumo; // apagado depois de escolhido: a tela mostra "Nenhum"
  const { organization_id: organizationId, settings, organizations: empresa } = funil as unknown as {
    organization_id: string;
    settings: { fields?: { key?: string }[] } | null;
    organizations: { locale: string | null } | null;
  };
  const declarados = new Set(settings?.fields?.map((f) => f.key));
  const idioma = normalizarIdioma(empresa?.locale);
  const { exclusao } = await recuperacaoDoTeste();

  const [etapas, negocios] = await Promise.all([
    admin.from("crm_stages").select("id, slug, position, is_won, is_lost").eq("organization_id", organizationId).eq("pipeline_id", funilId).eq("is_archived", false),
    admin
      .from("crm_leads")
      .select(`id, stage_id, custom_fields, ${CONTATO}`)
      .eq("organization_id", organizationId)
      .eq("pipeline_id", funilId)
      .in("status", ["open", "lost"])
      .gte("created_at", new Date(agora.getTime() - IDADE_MAXIMA_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(NEGOCIOS_POR_RODADA),
  ]);
  const erro = etapas.error ?? negocios.error;
  if (erro) throw new Error(`negócios do teste ilegíveis (${erro.code ?? "sem_codigo"})`);

  for (const n of (negocios.data ?? []) as unknown as (Negocio & { contacts?: Contato | null })[]) {
    const conta = contaDo(n);
    if (typeof conta !== "string" || !UUID.test(conta)) continue;
    try {
      const s = await ler(conta);
      const ctx = { organization_id: organizationId, actor: { type: "webhook_source" as const, id: "teste-gratis" }, requestId: randomUUID() };
      const novos = (s ? oQueSeSabe(s, idioma, exclusao ? (prazoDeExclusao(s, agora, { escreveuEm: ultimaMensagemDe(n.contacts) })?.excluiEm ?? null) : null) : []).flatMap(([chaves, valor]) => {
        const chave = chaves.find((c) => declarados.has(c));
        return chave && valor !== null && n.custom_fields?.[chave] !== valor ? [[chave, valor]] : [];
      });
      if (novos.length > 0) await updateLeadHandler(admin as never, ctx, n.id, { custom_fields: Object.fromEntries(novos) });
      const passo = s && passoDoTeste(s, agora);
      const alvo = passo && etapaDoPasso(passo, n.stage_id, (etapas.data ?? []) as EtapaDoFunil[]);
      if (!alvo) continue;
      await moveLeadHandler(
        admin as never,
        ctx,
        n.id,
        { to_stage_id: alvo.id, ...(alvo.is_lost ? { lost_reason: "no_response" } : {}) },
      );
      resumo.movidos += 1;
    } catch (e) {
      resumo.falhas += 1;
      logger.warn("cobranca.funil_do_teste_falhou", { organization_id: organizationId, lead_id: n.id, erro: e instanceof Error ? e.message : "desconhecido" });
    }
  }
  return resumo;
}

/**
 * O que a pessoa escreveu no formulário do site, com os rótulos do funil de quem vende: a ficha
 * da empresa mostra junto do que ela preencheu depois. Só os campos DECLARADOS no funil
 * escolhido pela instalação; leitura que falha não derruba a ficha.
 */
export async function formularioDoTeste(admin: SupabaseClient, conta: string): Promise<{ rotulo: string; valor: string; traduzir: false }[]> {
  const { funilId } = await recuperacaoDoTeste();
  if (funilId === null) return [];
  const { data: funil } = await admin.from("crm_pipelines").select("organization_id, settings").eq("id", funilId).maybeSingle();
  const { organization_id: organizationId, settings } = (funil ?? {}) as { organization_id?: string; settings?: { fields?: { key?: string; label?: string }[] } };
  if (!organizationId || !settings?.fields) return [];
  const { data: negocios } = await admin
    .from("crm_leads")
    .select("custom_fields, contacts!crm_leads_contact_id_fkey(phone_number)")
    .eq("organization_id", organizationId)
    .eq("pipeline_id", funilId)
    .or(`custom_fields->>cuenta_id.eq.${conta},custom_fields->>conta_id.eq.${conta}`)
    .order("created_at", { ascending: false })
    .limit(1);
  const negocio = (negocios as unknown as { custom_fields: Record<string, unknown> | null; contacts: { phone_number: string | null } | null }[] | null)?.[0];
  if (!negocio) return [];
  const campos = settings.fields.flatMap(({ key, label }) => {
    const valor = key && !CAMPOS_DO_PASSO.includes(key) ? negocio.custom_fields?.[key] : null;
    return label && (typeof valor === "string" || typeof valor === "number") && valor !== "" ? [{ rotulo: label, valor: String(valor), traduzir: false as const }] : [];
  });
  return [...(negocio.contacts?.phone_number ? [{ rotulo: "WhatsApp", valor: negocio.contacts.phone_number, traduzir: false as const }] : []), ...campos];
}
