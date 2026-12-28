/**
 * O LINK DO PRIMEIRO ACESSO — para a conta que nasceu sem a pessoa escolher uma
 * senha (teste pelo site, compra direta).
 *
 * O link de recuperação do provedor de auth vence em uma hora e vale um só: quem
 * abria o e-mail à noite encontrava "link inválido" sem nunca ter entrado, e um
 * segundo e-mail matava o primeiro. Este é assinado por nós, serve em todos os
 * lugares ao mesmo tempo (a página do site, o e-mail de boas-vindas, os de ajuda)
 * e morre sozinho quando a senha é criada: a marca `senha_pendente`, em
 * `app_metadata`, só o servidor escreve. A senha é o ÚLTIMO passo da guia de início, então
 * até lá este link é a porta de volta da pessoa.
 *
 * O token não abre sessão. Quem o apresenta em `/auth/confirm` — pelo botão, nunca
 * no GET — faz o servidor pedir ali o link de uso único do provedor.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";

import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

/** O `type` deste link em `/auth/confirm`, ao lado dos do provedor (`recovery`, `signup`…). */
export const TIPO_DO_PRIMEIRO_ACESSO = "primeiro_acesso";
/**
 * Para onde vai quem entra por ele no início curto: a senha é o último passo da guia. Quem
 * ainda não fez os dois passos do início é levado a eles pelo layout de `/app`.
 */
export const DEPOIS_DO_PRIMEIRO_ACESSO = "/app/primeiros-passos";
/**
 * Onde mais este link pode deixar a pessoa: o botão de um e-mail de cobrança leva ao plano.
 * Lista fechada, porque o parâmetro vem da URL: um caminho livre aqui seria redirecionamento aberto.
 */
const DESTINOS = { plano: "/app/settings/billing" } as const;
export type DestinoDoPrimeiroAcesso = keyof typeof DESTINOS;

/** O destino pedido em `para`; `null` quando não há pedido ou ele não está na lista. */
export function destinoPedido(para: string | null | undefined): string | null {
  return para && Object.hasOwn(DESTINOS, para) ? DESTINOS[para as DestinoDoPrimeiroAcesso] : null;
}

/** O nome do destino que abre este caminho, para quem já tem o caminho e quer o link. */
export function destinoQueAbre(caminho: string): DestinoDoPrimeiroAcesso | undefined {
  return (Object.keys(DESTINOS) as DestinoDoPrimeiroAcesso[]).find((d) => DESTINOS[d] === caminho);
}
const VALIDADE_MS = 30 * 24 * 60 * 60 * 1_000;
const FORMATO = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(\d{10})\.([0-9a-f]{64})$/;

const assinar = (corpo: string) => createHmac("sha256", env.INTERNAL_SECRET).update("primeiro-acesso-v1\0").update(corpo).digest("hex");

export function senhaPendente(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  return user?.app_metadata?.senha_pendente === true;
}

const base = () => env.NEXT_PUBLIC_APP_URL.trim().replace(/\/+$/, "");

export function tokenDoPrimeiroAcesso(userId: string, agora = Date.now()): string {
  const corpo = `${userId}.${Math.floor((agora + VALIDADE_MS) / 1_000)}`;
  return `${corpo}.${assinar(corpo)}`;
}

export function linkDoPrimeiroAcesso(userId: string, agora = Date.now(), para?: DestinoDoPrimeiroAcesso): string {
  return `${base()}/auth/confirm?type=${TIPO_DO_PRIMEIRO_ACESSO}&token_hash=${tokenDoPrimeiroAcesso(userId, agora)}${para ? `&para=${para}` : ""}`;
}

/**
 * O mesmo link no formato do botão de um modelo de WhatsApp, onde só o FIM da URL
 * varia (`<base>/entrar/{{1}}`, `app/entrar/[token]/route.ts`).
 */
export function prefixoDoBotaoDeEntrada(): string {
  return `${base()}/entrar/`;
}

/** De quem é o token; `null` quando a assinatura não confere ou ele venceu. */
export function donoDoPrimeiroAcesso(token: string | null, agora = Date.now()): string | null {
  const partes = FORMATO.exec(token ?? "");
  if (!partes) return null;
  const [, userId, vence, recebida] = partes as unknown as [string, string, string, string];
  const confere = timingSafeEqual(Buffer.from(recebida, "hex"), Buffer.from(assinar(`${userId}.${vence}`), "hex"));
  return confere && Number(vence) * 1_000 > agora ? userId : null;
}

/** Troca o nosso token pelo de uso único do provedor. */
export async function abrirPrimeiroAcesso(
  admin: SupabaseClient,
  token: string | null,
): Promise<{ tipo: "abrir"; userId: string; tokenHash: string } | { tipo: "ja_tem_senha" } | { tipo: "invalido" }> {
  const userId = donoDoPrimeiroAcesso(token);
  if (userId === null) return { tipo: "invalido" };
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user?.email) return { tipo: "invalido" };
  if (!senhaPendente(data.user)) return { tipo: "ja_tem_senha" };
  const link = await admin.auth.admin.generateLink({ type: "recovery", email: data.user.email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) {
    logger.error("acesso.primeiro_acesso.link_nao_gerado", { user_id: userId, codigo: link.error?.code ?? null });
    return { tipo: "invalido" };
  }
  return { tipo: "abrir", userId, tokenHash };
}

/**
 * Quem está com o link, para a tela de entrada receber a pessoa pelo nome. Só lê, não
 * gasta nada. Leitura que falha não fecha a porta: a tela abre sem o nome, e quem decide
 * de verdade é o botão (`abrirPrimeiroAcesso`).
 */
export async function quemTemOPrimeiroAcesso(
  admin: SupabaseClient,
  token: string,
): Promise<{ tipo: "invalido" } | { tipo: "ja_tem_senha" } | { tipo: "abrir"; userId: string; nomeCompleto: unknown; idioma: string | null }> {
  const userId = donoDoPrimeiroAcesso(token);
  if (userId === null) return { tipo: "invalido" };
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user) return { tipo: "abrir", userId, nomeCompleto: null, idioma: null };
  if (!senhaPendente(data.user)) return { tipo: "ja_tem_senha" };
  const { full_name: nomeCompleto, locale } = data.user.user_metadata ?? {};
  return { tipo: "abrir", userId, nomeCompleto, idioma: typeof locale === "string" ? locale : null };
}
