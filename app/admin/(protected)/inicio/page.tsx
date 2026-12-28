import { notFound } from "next/navigation";

import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

import { VisorDoInicio } from "./_visor";

export const metadata = { title: "Início do cliente — Admin Plataforma" };
export const dynamic = "force-dynamic";

/** Ver o começo do cliente sem abrir uma conta nova. Só existe onde há início curto: com a cobrança ligada. */
export default async function InicioDoClientePage() {
  const { user } = await requirePlatformAdmin();
  if (!(await moduloLigado(createAdminClient(), "cobranca"))) notFound();
  const idioma = normalizarIdioma((user.user_metadata?.locale as string | undefined) ?? null);
  const t = (texto: string) => traduzir(texto, idioma);
  return (
    <div className="space-y-6" data-testid="inicio-do-cliente">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Início do cliente")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          {t("As telas que o seu cliente vê ao se cadastrar, na ordem em que ele passa. É uma empresa de exemplo: nada é gravado, enviado nem cobrado.")}
        </p>
      </div>
      <VisorDoInicio />
    </div>
  );
}
