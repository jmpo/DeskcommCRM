import Link from "next/link";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { traduzir } from "@/lib/i18n/dicionario";
import { tituloDaTelaPublica } from "@/lib/i18n/titulo-da-tela-publica";
import { destinoPedido, quemTemOPrimeiroAcesso, TIPO_DO_PRIMEIRO_ACESSO } from "@/lib/auth/primeiro-acesso";
import { contaDoPrimeiroAcesso } from "@/lib/onboarding/contexto";
import { createAdminClient } from "@/lib/supabase/admin";

import { EntradaDoPrimeiroAcesso } from "./_entrada";

// A aba no idioma do visitante, como o corpo (`lib/i18n/titulo-da-tela-publica.ts`).
export const generateMetadata = () => tituloDaTelaPublica((t) => t("Confirmar acesso"));

/**
 * Parada dos links de e-mail (recuperação, convite, confirmação de cadastro).
 *
 * `/auth/confirm` não gasta mais o `token_hash` no GET: verificadores de link
 * (Safe Links do Hotmail/Outlook, gateways de e-mail corporativos) abrem o link
 * na entrega e ficavam com o token de uso único antes da pessoa. Esta tela só
 * devolve o token num formulário; quem o gasta é o POST do botão, que nenhum
 * verificador aperta. Sem JavaScript de propósito: o botão funciona em qualquer
 * navegador, inclusive o embutido do app de e-mail.
 */
export default async function ContinuarPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; para?: string }>;
}) {
  const { token_hash: tokenHash, type, para } = await searchParams;
  if (tokenHash && type === TIPO_DO_PRIMEIRO_ACESSO) {
    const quem = await quemTemOPrimeiroAcesso(createAdminClient(), tokenHash);
    if (quem.tipo === "invalido") redirect("/login?error=link_invalido");
    // Com destino pedido, quem já tem senha vai a ele: a sessão aberta entra, e sem ela o proxy pede o login.
    if (quem.tipo === "ja_tem_senha") redirect(destinoPedido(para) ?? "/login?acesso=ja_criado");
    const conta = await contaDoPrimeiroAcesso(quem.userId);
    if (conta.curto) return <EntradaDoPrimeiroAcesso token={tokenHash} quem={quem} voltando={conta.voltando} para={para} />;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = await idiomaDoVisitante((user?.user_metadata?.locale as string | undefined) ?? null);
  const t = (texto: string) => traduzir(texto, idioma);

  if (!tokenHash || !type) {
    return (
      <div className="space-y-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Link inválido ou incompleto")}</h1>
        <p className="text-sm text-muted-foreground">{t("Peça um novo link para continuar.")}</p>
        <Link href="/login/forgot" className="text-sm font-medium text-foreground underline underline-offset-4">
          {t("Recuperar senha")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Confirmar acesso")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Para sua segurança, confirme que foi você quem abriu este link.")}
        </p>
      </div>
      <form method="post" action="/auth/confirm">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <Button type="submit" className="w-full">
          {t("Continuar")}
        </Button>
      </form>
    </div>
  );
}
