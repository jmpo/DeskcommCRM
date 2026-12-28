"use client";

import { useState, useTransition } from "react";

import { acceptWelcome } from "@/app/actions/onboarding/acceptWelcome";
import { Mascote } from "@/components/inicio/Mascote";
import { Barra } from "@/components/inicio/Pecas";
import { Realce } from "@/components/inicio/Realce";
import { useT } from "@/hooks/i18n/useT";

const LIMITE = 280;

/** O exemplo entra ESCRITO no campo: mudar uma frase é mais fácil que começar uma. */
const EXEMPLOS = [
  { nome: "Comida", texto: "Rotisseria: frango assado, salgados e pratos do dia para levar." },
  { nome: "Roupa", texto: "Roupa feminina, do P ao GG, com entrega." },
  { nome: "Clínica", texto: "Clínica odontológica: consultas, limpeza e ortodontia." },
  { nome: "Serviços", texto: "Instalação de pisos e forros, com orçamento a domicílio." },
];

/**
 * O PASSO 1 DO INÍCIO CURTO: uma pergunta. Nome, fuso e idioma já vieram do cadastro no
 * site; preço, horário e entrega ficam para a guia de dentro. O nome só é pedido quando a
 * empresa ainda está com o provisório.
 */
export function ContarOQueVende({
  orgId,
  nome,
  fuso,
  jaContou,
}: {
  orgId: string;
  nome: string | null;
  fuso: string;
  jaContou: string;
}) {
  const t = useT();
  const [oQueFaz, setOQueFaz] = useState(jaContou);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, startTransition] = useTransition();

  return (
    <form
      className="ini-coluna-form"
      action={(dados) => {
        setErro(null);
        startTransition(async () => {
          const r = await acceptWelcome(dados);
          if (r && !r.ok) {
            setErro(
              r.error === "organization_changed"
                ? t("A empresa ativa mudou. Recarregue a página antes de continuar.")
                : t("Não consegui salvar. Tente de novo em alguns segundos."),
            );
          }
        });
      }}
    >
      <p className="ini-passos">
        {t("Passo {n} de {total}").replace("{n}", "1").replace("{total}", "2")} <Barra feitos={1} total={2} />
      </p>
      <div className="ini-grupo">
        <h1 className="ini-titulo">
          {nome ? <Realce texto={t("O que a [{nome}] vende?")} nome={nome} /> : <Realce texto={t("O que o [seu negócio] vende?")} />}
        </h1>
        <p className="ini-texto">{t("Uma linha basta. O resto o seu assistente monta.")}</p>
      </div>

      <input type="hidden" name="organization_id" value={orgId} />
      <input type="hidden" name="timezone" value={fuso} />
      {nome ? (
        <input type="hidden" name="display_name" value={nome} />
      ) : (
        <div className="ini-grupo">
          <label className="ini-rotulo" htmlFor="display_name">
            {t("Como se chama o seu negócio?")}
          </label>
          <input className="ini-campo" id="display_name" name="display_name" minLength={2} maxLength={120} required autoComplete="organization" />
        </div>
      )}

      <div className="ini-grupo">
        <label className="ini-rotulo" htmlFor="o_que_faz">
          {t("Escreva como contaria a um cliente")}
        </label>
        <textarea
          className="ini-campo"
          id="o_que_faz"
          name="o_que_faz"
          value={oQueFaz}
          onChange={(e) => setOQueFaz(e.target.value)}
          maxLength={LIMITE}
          required
        />
      </div>

      <div className="ini-grupo">
        <p className="ini-miudo">{t("Não sabe como começar? Toque em um e mude o que quiser:")}</p>
        <div className="ini-exemplos">
          {EXEMPLOS.map((e) => (
            <button key={e.nome} type="button" className="ini-exemplo" aria-pressed={oQueFaz === t(e.texto)} onClick={() => setOQueFaz(t(e.texto))}>
              {t(e.nome)}
            </button>
          ))}
        </div>
      </div>

      <div className="ini-fundo">
        <div className="ini-recado">
          <Mascote pose="espia" />
          <p>{t("Preços, horários e entregas você acrescenta depois.")}</p>
        </div>
        {erro && (
          <p role="alert" className="ini-erro">
            {erro}
          </p>
        )}
        <button type="submit" className="ini-botao" disabled={salvando || oQueFaz.trim() === ""}>
          {salvando ? t("Preparando…") : t("Preparar meu assistente")}
        </button>
        <p className="ini-miudo">
          {t("Ao continuar, você aceita os")}{" "}
          <a className="ini-link" href="/legal/terms" target="_blank" rel="noreferrer">
            {t("Termos de Uso")}
          </a>{" "}
          {t("e a")}{" "}
          <a className="ini-link" href="/legal/privacy" target="_blank" rel="noreferrer">
            {t("Política de Privacidade")}
          </a>
          .
        </p>
      </div>
    </form>
  );
}
