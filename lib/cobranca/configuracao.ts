/**
 * A CONFIGURAÇÃO DA COBRANÇA NA INSTALAÇÃO (spec cobrança do revendedor §10).
 *
 * Todas as chaves moram em `platform_config` e são escritas SÓ pela tela de
 * Cobrança: a Conexão confere a chave com o provedor, registra o webhook e
 * recusa trocar o provedor de quem tem assinatura viva; a Régua valida o
 * intervalo. Por isso aqui vale só o que veio do BANCO (`fonte === "banco"`):
 * uma STRIPE_SECRET_KEY esquecida no `.env` não pode virar a chave de cobrança
 * sem passar por nada disso. Lido a cada uso, sem memo: trocar pela tela vale
 * no worker na hora (mesmo contrato de `lib/instalacao/config.ts`).
 */
import { DIAS_EXTRAS_MAXIMO, PROVEDORES_DE_COBRANCA, type ProvedorDeCobranca } from "@/lib/cobranca/vocabulario";
import { valorDaInstalacao, type ValorDaInstalacao } from "@/lib/instalacao/config";

/** D-5: 7 dias por padrão, ajustável de 5 a 30. O piso mora aqui também (boleto + fim de semana). */
export const TOLERANCIA_PADRAO_DIAS = 7;
export const TOLERANCIA_MINIMA_DIAS = 5;
export const TOLERANCIA_MAXIMA_DIAS = 30;

export function doBanco(v: ValorDaInstalacao): string | null {
  return v.fonte === "banco" ? v.valor : null;
}

export async function toleranciaDias(): Promise<number> {
  const bruto = doBanco(await valorDaInstalacao("COBRANCA_TOLERANCIA_DIAS"));
  const dias = bruto === null ? Number.NaN : Number(bruto);
  if (!Number.isInteger(dias)) return TOLERANCIA_PADRAO_DIAS;
  return Math.min(TOLERANCIA_MAXIMA_DIAS, Math.max(TOLERANCIA_MINIMA_DIAS, dias));
}

/**
 * Fork: os e-mails de ajuda a quem parou no meio do teste, o funil que acompanha cada um e os
 * dias a mais de quem chega ao fim sem ter conectado o WhatsApp. Os três nascem desligados.
 */
export async function recuperacaoDoTeste(): Promise<{ emails: boolean; funilId: string | null; diasExtras: number; exclusao: boolean }> {
  const [emails, funil, dias, exclusao] = await Promise.all([
    valorDaInstalacao("TESTE_GRATIS_EMAILS"),
    valorDaInstalacao("TESTE_GRATIS_FUNIL"),
    valorDaInstalacao("TESTE_GRATIS_DIAS_EXTRAS"),
    valorDaInstalacao("TESTE_GRATIS_EXCLUSAO"),
  ]);
  const extras = Number(doBanco(dias) ?? 0);
  return {
    emails: doBanco(emails) === "ligado",
    funilId: doBanco(funil),
    diasExtras: Number.isInteger(extras) ? Math.min(DIAS_EXTRAS_MAXIMO, Math.max(0, extras)) : 0,
    exclusao: doBanco(exclusao) === "ligado",
  };
}

/** O provedor das assinaturas NOVAS (D-8). As antigas seguem no provedor da linha. */
export async function provedorDaInstalacao(): Promise<ProvedorDeCobranca | null> {
  const bruto = doBanco(await valorDaInstalacao("COBRANCA_PROVEDOR"));
  return PROVEDORES_DE_COBRANCA.find((p) => p === bruto) ?? null;
}

/**
 * A chave de API do provedor. Um literal por provedor, de propósito: a cerca
 * `painel-nao-promete-o-que-nao-cumpre` procura `valorDaInstalacao("<CHAVE>")`.
 */
export async function chaveDoProvedor(id: ProvedorDeCobranca): Promise<string | null> {
  if (id === "stripe") return doBanco(await valorDaInstalacao("STRIPE_SECRET_KEY"));
  if (id === "efi") return doBanco(await valorDaInstalacao("EFI_CLIENT"));
  if (id === "polar") return doBanco(await valorDaInstalacao("POLAR_ACCESS_TOKEN"));
  return doBanco(await valorDaInstalacao("ASAAS_API_KEY"));
}

/** O segredo com que o aviso do provedor é conferido: o `whsec_` da Stripe e do Polar, o token do Asaas. */
export async function segredoDoWebhook(id: ProvedorDeCobranca): Promise<string | null> {
  if (id === "stripe") return doBanco(await valorDaInstalacao("STRIPE_WEBHOOK_SECRET"));
  if (id === "efi") return doBanco(await valorDaInstalacao("EFI_WEBHOOK_TOKEN"));
  if (id === "polar") return doBanco(await valorDaInstalacao("POLAR_WEBHOOK_SECRET"));
  return doBanco(await valorDaInstalacao("ASAAS_WEBHOOK_TOKEN"));
}
