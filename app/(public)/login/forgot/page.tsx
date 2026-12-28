import Link from "next/link";

import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { createClient } from "@/lib/supabase/server";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { traduzir } from "@/lib/i18n/dicionario";
import { tituloDaTelaPublica } from "@/lib/i18n/titulo-da-tela-publica";

// A aba no idioma do visitante, como o corpo (`lib/i18n/titulo-da-tela-publica.ts`).
export const generateMetadata = () => tituloDaTelaPublica((t) => t("Recuperar senha"));

/** `?primeira=1`: a pessoa entrou por um link e nunca teve senha. O caminho é o mesmo; as palavras, não. */
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ primeira?: string }> }) {
  const primeira = (await searchParams).primeira === "1";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = await idiomaDoVisitante(
    (user?.user_metadata?.locale as string | undefined) ?? null,
  );
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{t(primeira ? "Crie sua senha" : "Recuperar senha")}</h1>
        <p className="text-sm text-muted-foreground">
          {t(
            primeira
              ? "Escreva o e-mail com que você se cadastrou e enviamos um link para criá-la."
              : "Informe seu e-mail e enviaremos um link de redefinição",
          )}
        </p>
      </div>
      <ForgotPasswordForm primeira={primeira} />
      <p className="text-center text-sm text-muted-foreground">
        {t(primeira ? "Já tem senha?" : "Lembrou a senha?")}{" "}
        <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
          {t("Entrar")}
        </Link>
      </p>
    </div>
  );
}
