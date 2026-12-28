import { redirect } from "next/navigation";

import { fonteDoInicio } from "@/app/fonte-do-inicio";
import { MarcaDoInicio } from "@/components/inicio/MarcaDoInicio";
import { Mascote } from "@/components/inicio/Mascote";
import { Seta } from "@/components/inicio/Pecas";
import { Realce } from "@/components/inicio/Realce";
import { quemTemOPrimeiroAcesso, TIPO_DO_PRIMEIRO_ACESSO } from "@/lib/auth/primeiro-acesso";
import { traduzir } from "@/lib/i18n/dicionario";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { comecaCurto } from "@/lib/onboarding/contexto";
import { primeiroNome } from "@/lib/onboarding/primeiro-nome";
import { createAdminClient } from "@/lib/supabase/admin";

import "@/components/inicio/inicio.css";

/** Em que ponto da conta a pessoa está ao abrir o link: na primeira vez, ou voltando pelo e-mail. */
async function momentoDaConta(userId: string): Promise<{ voltando: boolean; curto: boolean }> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("user_organizations")
    .select("organization_id, organizations(onboarded_at, onboarding_state)")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .limit(1)
    .maybeSingle();
  const org = (Array.isArray(data?.organizations) ? data.organizations[0] : data?.organizations) as
    | { onboarded_at: string | null; onboarding_state: { welcome?: unknown } | null }
    | null
    | undefined;
  return {
    voltando: Boolean(org?.onboarded_at || org?.onboarding_state?.welcome),
    curto: data ? await comecaCurto(data.organization_id as string) : false,
  };
}

/**
 * A ENTRADA de quem ganhou a conta e ainda não escolheu uma senha: um botão, e está dentro.
 *
 * Medido em 28/12/2026: de 13 pessoas que abriram este link, 5 pararam na tela de criar a
 * senha, que vinha logo depois. Ela agora é o último passo da guia de dentro do sistema.
 *
 * Continua sendo um formulário com botão, e sem depender de JavaScript, pelos motivos do
 * cabeçalho de `page.tsx`: quem abre o link sozinho é o verificador do e-mail.
 */
export async function EntradaDoPrimeiroAcesso({ token }: { token: string }) {
  const quem = await quemTemOPrimeiroAcesso(createAdminClient(), token);
  if (quem.tipo === "invalido") redirect("/login?error=link_invalido");
  if (quem.tipo === "ja_tem_senha") redirect("/login?acesso=ja_criado");

  const [idioma, momento] = await Promise.all([idiomaDoVisitante(quem.idioma), momentoDaConta(quem.userId)]);
  const t = (texto: string) => traduzir(texto, idioma);
  const nome = primeiroNome(quem.nomeCompleto);

  return (
    <div className={`inicio ini-entrada ${fonteDoInicio.variable}`} data-testid="entrada-do-primeiro-acesso">
      <div className="ini-entrada-cena">
        <MarcaDoInicio />
        <div className="ini-entrada-boneco">
          <p className="ini-balao">
            {nome ? t("Olá, {nome}! Que bom ter você aqui.").replace("{nome}", () => nome) : t("Olá! Que bom ter você aqui.")}
          </p>
          <Mascote pose="acena" />
        </div>
      </div>
      <div className="ini-entrada-folha">
        <h1 className="ini-titulo">
          <Realce texto={momento.voltando ? t("Continue [de onde parou]") : t("Sua conta [já está pronta]")} />
        </h1>
        <p className="ini-texto">
          {momento.voltando
            ? t("Está tudo guardado: o que você contou e o seu assistente.")
            : momento.curto
              ? t("Conte o que você vende e veja o seu assistente responder. São dois passos.")
              : t("Conte o que você vende e veja o seu assistente responder.")}
        </p>
        <form method="post" action="/auth/confirm">
          <input type="hidden" name="token_hash" value={token} />
          <input type="hidden" name="type" value={TIPO_DO_PRIMEIRO_ACESSO} />
          <button type="submit" className="ini-botao">
            {t("Entrar")} <Seta />
          </button>
        </form>
        <p className="ini-miudo">{t("Sem senha por enquanto: você a cria depois, lá dentro.")}</p>
      </div>
    </div>
  );
}
