"use client";

import type { SyntheticEvent } from "react";

import { PreviaDoInicio } from "@/components/inicio/previa";
import { enderecoDaPrevia, gestoNaPrevia, vizinhaDaPrevia, type TelaDaPrevia } from "@/lib/onboarding/previa-do-inicio";

/** Os formulários que a própria tela responde com um exemplo: o da conversa e o do código. */
const RESPONDEM_SOZINHOS = ".ini-chat, [data-testid='conexao-pelo-celular']";

/** Fica entre a pessoa e as telas de verdade: o que gravaria leva à próxima, e nada é gravado. */
export function MolduraDaPrevia({ tela, children }: { tela: TelaDaPrevia; children: React.ReactNode }) {
  const ir = (passo: 1 | -1) => {
    const proxima = vizinhaDaPrevia(tela, passo);
    if (proxima) window.location.assign(enderecoDaPrevia(proxima));
  };
  const barrar = (e: SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <PreviaDoInicio value={{ avancar: () => ir(1) }}>
      <div
        className="min-h-dvh bg-background"
        data-testid="previa-do-inicio"
        data-tela={tela}
        onClickCapture={(e) => {
          const gesto = gestoNaPrevia(e.target as Element, tela);
          if (gesto === "deixa") return;
          barrar(e);
          if (gesto !== "cala") ir(gesto === "avanca" ? 1 : -1);
        }}
        onSubmitCapture={(e) => {
          if ((e.target as Element).closest(RESPONDEM_SOZINHOS)) return;
          barrar(e);
          ir(1);
        }}
      >
        {children}
      </div>
    </PreviaDoInicio>
  );
}
