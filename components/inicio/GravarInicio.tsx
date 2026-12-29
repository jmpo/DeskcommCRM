"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import type { Gravacao } from "@/lib/gravacao/gravador";

/** Liga a gravação enquanto a tela está aberta. O gravador só é baixado aqui, e a tela funciona sem ele. */
export function GravarInicio({ chave, endereco, conta }: Gravacao) {
  const caminho = usePathname();

  useEffect(() => {
    let parar: (() => void) | null = null;
    let saiu = false;
    import("@/lib/gravacao/gravador")
      .then((m) => {
        if (!saiu) parar = m.gravar({ chave, endereco, conta });
      })
      .catch(() => undefined);
    return () => {
      saiu = true;
      parar?.();
    };
  }, [chave, endereco, conta]);

  useEffect(() => {
    import("@/lib/gravacao/gravador").then((m) => m.marcarTela()).catch(() => undefined);
  }, [caminho]);

  return null;
}
