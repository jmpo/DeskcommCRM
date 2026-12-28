"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { entrarNoSistema } from "@/app/actions/onboarding/entrarNoSistema";
import { ConversaDeProva } from "@/components/inicio/ConversaDeProva";
import { Barra, SetaDeVolta } from "@/components/inicio/Pecas";
import { Realce } from "@/components/inicio/Realce";
import { useT } from "@/hooks/i18n/useT";

/** O PASSO 2 DO INÍCIO CURTO: ver o assistente responder, e entrar. */
export function VejaEleAtender({ negocio }: { negocio: string }) {
  const t = useT();
  const [respondeu, setRespondeu] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [entrando, startTransition] = useTransition();

  return (
    <>
      <div className="ini-grupo">
        <Link href="/onboarding/welcome" className="ini-voltar">
          <SetaDeVolta /> {t("Voltar")}
        </Link>
        <p className="ini-passos">
          {t("Passo {n} de {total}").replace("{n}", "2").replace("{total}", "2")} <Barra feitos={2} total={2} />
        </p>
      </div>
      <div className="ini-grupo">
        <h1 className="ini-titulo">
          <Realce texto={t("Veja ele [atender]")} />
        </h1>
        <p className="ini-texto" role="status">
          {respondeu
            ? t("É assim que ele responde, com o que você escreveu.")
            : t("Faça de cliente: toque em enviar e veja o que ele responde.")}
        </p>
      </div>
      <ConversaDeProva negocio={negocio} aoResponder={() => setRespondeu(true)} />
      {falhou && (
        <p role="alert" className="ini-erro">
          {t("Não consegui salvar. Tente de novo em alguns segundos.")}
        </p>
      )}
      <button
        type="button"
        className={`ini-botao${respondeu ? "" : " ini-botao-claro"}`}
        disabled={entrando}
        onClick={() => {
          setFalhou(false);
          startTransition(async () => {
            const r = await entrarNoSistema(respondeu);
            if (r && !r.ok) setFalhou(true);
          });
        }}
      >
        {entrando ? t("Entrando…") : t("Entrar no meu sistema")}
      </button>
    </>
  );
}
