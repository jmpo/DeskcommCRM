"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { dispensarGuiaDeInicio } from "@/app/actions/onboarding/dispensarGuiaDeInicio";
import { useT } from "@/hooks/i18n/useT";
import type { FaixaDaGuia } from "@/lib/onboarding/guia-de-inicio";

/** Quanto falta para a empresa nova atender. O estado mora em `lib/onboarding/guia-de-inicio.ts`. */
export function FaixaDaGuiaDeInicio({ guia }: { guia: NonNullable<FaixaDaGuia> }) {
  const t = useT();
  const caminho = usePathname();
  const [dispensada, setDispensada] = useState(false);
  const [pendente, startTransition] = useTransition();
  if (dispensada || caminho === "/app/primeiros-passos") return null;

  return (
    <div
      role="status"
      data-testid="faixa-da-guia-de-inicio"
      className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/95 px-4 py-2 text-sm backdrop-blur"
    >
      <span>
        {t("Primeiros passos: {feitos} de {total}. Próximo: {passo}.")
          .replace("{feitos}", String(guia.feitos))
          .replace("{total}", String(guia.total))
          .replace("{passo}", t(guia.proximo))}
      </span>
      <span className="flex items-center gap-2">
        <Link
          href="/app/primeiros-passos"
          className="rounded-md border bg-background px-3 py-1 font-medium hover:bg-accent max-md:inline-flex max-md:min-h-11 max-md:items-center"
        >
          {t("Ver o que falta")}
        </Link>
        <button
          type="button"
          disabled={pendente}
          onClick={() =>
            startTransition(async () => {
              const r = await dispensarGuiaDeInicio();
              if (r.ok) setDispensada(true);
              else toast.error(t("Não foi possível ocultar agora. Tente de novo."));
            })
          }
          className="px-2 py-1 text-muted-foreground underline-offset-2 hover:underline disabled:opacity-60 max-md:min-h-11"
        >
          {t("Ocultar")}
        </button>
      </span>
    </div>
  );
}
