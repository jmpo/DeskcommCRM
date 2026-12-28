"use client";

import { useEffect, useRef, useState } from "react";

import { useT } from "@/hooks/i18n/useT";

import { Mascote } from "./Mascote";
import { usePrevia } from "./previa";

interface Fala {
  de: "cliente" | "assistente";
  texto: string;
}

interface Pronto {
  agente_id: string;
  versao_id: string;
}

/** Quanto da conversa acompanha cada mensagem nova: o ensaio aceita 30, e aqui ninguém chega lá. */
const MEMORIA = 20;

/** O cabeçalho do balão: «La Espiga» → «LE». */
function iniciais(nome: string): string {
  const palavras = nome.trim().split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p));
  return (palavras.length > 1 ? palavras.slice(0, 2).map((p) => [...p][0]) : [...(palavras[0] ?? "")].slice(0, 2)).join("").toLocaleUpperCase();
}

async function pedir<T>(rota: string, corpo?: unknown): Promise<T> {
  const r = await fetch(rota, { method: "POST", headers: { "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const json = (await r.json()) as { data?: T };
  if (!r.ok || !json.data) throw new Error(`http_${r.status}`);
  return json.data;
}

/**
 * A pessoa faz de cliente e vê o assistente responder, antes de conectar número nenhum.
 *
 * O assistente começa a ser preparado assim que a tela abre
 * (`POST /api/v1/onboarding/atendente`); quem envia antes de ele ficar pronto espera um
 * pouco mais, com a tela dizendo o que está acontecendo. A resposta é o ensaio de sempre
 * (`…/versions/:vid/test`): o motor de verdade, sem enviar nada a ninguém.
 */
export function ConversaDeProva({ negocio, aoResponder }: { negocio: string; aoResponder: () => void }) {
  const t = useT();
  const previa = usePrevia();
  const [falas, setFalas] = useState<Fala[]>([]);
  const [texto, setTexto] = useState(() => t("Olá, quero fazer um pedido"));
  const [espera, setEspera] = useState<null | "preparando" | "escrevendo">(null);
  const [falhou, setFalhou] = useState(false);
  const preparo = useRef<Promise<Pronto> | null>(null);
  const corpo = useRef<HTMLDivElement>(null);

  const preparar = () => {
    preparo.current ??= pedir<Pronto>("/api/v1/onboarding/atendente").catch((e: unknown) => {
      preparo.current = null; // a próxima mensagem tenta de novo
      throw e;
    });
    return preparo.current;
  };

  useEffect(() => {
    if (previa) return;
    preparar().catch(() => undefined); // quem avisa é o envio: até lá não há o que a pessoa possa fazer
  }, [previa]);

  /** O ensaio de verdade; na prévia, uma resposta pronta, sem gastar IA nem preparar assistente nenhum. */
  async function responder(mensagem: string, antes: Fala[]): Promise<string> {
    if (previa) {
      setEspera("escrevendo");
      await new Promise((r) => setTimeout(r, 900));
      return t("Olá! Claro que sim. O que você gostaria de pedir?");
    }
    const { agente_id, versao_id } = await preparar();
    setEspera("escrevendo");
    const r = await pedir<{ status?: string; final_text?: string }>(`/api/v1/ai/agents/${agente_id}/versions/${versao_id}/test`, {
      sample_message: mensagem,
      history: antes.slice(-MEMORIA).map((f) => ({ direction: f.de === "cliente" ? "inbound" : "outbound", body: f.texto })),
    });
    const resposta = r.final_text?.trim();
    // O ensaio responde 200 também quando o turno falha: quem diz é o `status` (#2686).
    if (!resposta || (r.status && !["completed", "ok"].includes(r.status))) throw new Error(r.status ?? "sem_texto");
    return resposta;
  }

  useEffect(() => {
    corpo.current?.scrollTo({ top: corpo.current.scrollHeight, behavior: "smooth" });
  }, [falas, espera]);

  async function enviar() {
    const mensagem = texto.trim();
    if (!mensagem || espera) return;
    const antes = falas;
    setFalas([...antes, { de: "cliente", texto: mensagem }]);
    setTexto("");
    setFalhou(false);
    setEspera("preparando");
    try {
      const resposta = await responder(mensagem, antes);
      setFalas([...antes, { de: "cliente", texto: mensagem }, { de: "assistente", texto: resposta }]);
      aoResponder();
    } catch {
      setFalas(antes);
      setTexto(mensagem);
      setFalhou(true);
    } finally {
      setEspera(null);
    }
  }

  const respondeu = falas.some((f) => f.de === "assistente");

  return (
    <div className="ini-chat" data-testid="conversa-de-prova">
      <div className="ini-chat-topo">
        <span className="ini-iniciais" aria-hidden>
          {iniciais(negocio)}
        </span>
        <span>
          <strong>{negocio}</strong>
          <span>{t("Seu assistente, em teste")}</span>
        </span>
      </div>
      <div className="ini-chat-corpo" ref={corpo} role="log" aria-live="polite">
        {falas.length === 0 && !espera && !falhou && (
          <div className="ini-chat-vazio">
            <Mascote pose="espia" />
            <p>
              {t("A mensagem já está escrita.")}
              <br />
              {t("É só tocar em enviar.")}
            </p>
          </div>
        )}
        {falas.map((f, i) => (
          <p key={i} className={`ini-fala ini-fala-${f.de}`}>
            {f.texto}
          </p>
        ))}
        {espera && (
          <p className="ini-digitando" role="status">
            <i aria-hidden>
              <b />
            </i>
            {espera === "preparando" ? t("Lendo o que você contou") : t("Escrevendo")}
          </p>
        )}
        {falhou && (
          <p role="alert" className="ini-erro">
            {t("Seu assistente não conseguiu responder agora. A sua mensagem ficou escrita aí embaixo: toque em enviar de novo.")}
          </p>
        )}
      </div>
      <form
        className="ini-chat-escrever"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={1000}
          aria-label={t("Mensagem")}
          placeholder={respondeu ? t("Escreva outra pergunta") : t("Escreva como um cliente")}
          autoComplete="off"
        />
        <button type="submit" className="ini-enviar" aria-label={t("Enviar")} disabled={espera !== null || texto.trim() === ""}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M4 12 20 4l-5 16-3.5-6.5L4 12Z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
    </div>
  );
}
