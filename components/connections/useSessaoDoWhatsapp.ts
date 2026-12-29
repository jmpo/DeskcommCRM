"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { randomId } from "@/lib/random-id";
import { esquecerCodigo } from "./codigo-em-uso";

export type StatusDaSessao =
  | "INIT"
  | "STARTING"
  | "SCAN_QR_CODE"
  | "WORKING"
  | "FAILED"
  | "STOPPED"
  | "NOT_STARTED"
  | "ERROR";

export interface SessaoDoWhatsapp {
  status: StatusDaSessao;
  session: string | null;
  channel_session_id?: string;
  error?: string;
}

const ROTA = "/api/v1/onboarding/whatsapp/session";

/**
 * O código morre com a SESSÃO, não com o pedido: ela espera uns 160 s e cai, tenha ou não
 * alguém digitando. A tela promete dois minutos, então pedir depois disto exige outra sessão.
 */
const AINDA_CABE_UM_CODIGO_MS = 35_000;
const ESPERA_ENTRE_LEITURAS_MS = 1_500;
const LEITURAS_ATE_SUBIR = 12;

/**
 * A sessão do número que se conecta pelo CELULAR (QR ou código): sobe, acompanha e
 * recomeça. Uma lógica só para as duas telas que conectam o primeiro número — o wizard
 * (`app/onboarding/connect-whatsapp`) e a guia (`app/app/primeiros-passos/conectar`).
 *
 * `ligada` é a ESCOLHA da pessoa, nunca a montagem da tela: enquanto a sessão subia ao
 * montar, o canal nascia por código de barras só porque alguém pisou na rota.
 */
export function useSessaoDoWhatsapp({ ligada, sessionName }: { ligada: boolean; sessionName: string }) {
  const t = useT();
  const createKey = useRef<string | null>(null);
  const restartKey = useRef<string | null>(null);
  const [info, setInfo] = useState<SessaoDoWhatsapp>({ status: "INIT", session: sessionName });
  const [qrTick, setQrTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const status = info.status;

  // O código que vence é ARQUIVADO no banco (#3416), e a leitura passa a responder
  // `NOT_STARTED`, sem sessão. Depois de um código na tela, isso é «venceu», nunca
  // «o serviço não respondeu»: em 26/12/2026 uma cliente em teste recebeu a segunda.
  const mostrouCodigo = useRef(false);
  /** Quando esta tela viu a sessão subir. `null` = já estava à espera, há quanto tempo não se sabe. */
  const subiuEm = useRef<number | null>(null);
  const renovando = useRef(false);
  const receberSessao = useCallback((sessao: SessaoDoWhatsapp) => {
    if (sessao.status === "STARTING") subiuEm.current = Date.now();
    // Trocando a sessão por baixo do formulário: a tela só sabe do resultado.
    if (renovando.current && sessao.status !== "WORKING") return;
    if (sessao.status === "SCAN_QR_CODE") mostrouCodigo.current = true;
    // Subindo, conectada ou caída: o código guardado era de outra espera e não vale mais.
    else esquecerCodigo();
    const venceu = sessao.status === "NOT_STARTED" && mostrouCodigo.current;
    setInfo(venceu ? { ...sessao, status: "FAILED" } : sessao);
  }, []);

  useEffect(() => {
    if (!ligada) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const res = await fetch(ROTA, { method: "POST", headers: { "Idempotency-Key": createKey.current ??= randomId() } });
        const json = (await res.json()) as { data?: SessaoDoWhatsapp; error?: { message?: string } };
        if (cancelled) return;
        if (json.data) {
          receberSessao(json.data);
          return;
        }
        // MEDIDO percorrendo o wizard com o serviço de WhatsApp fora do ar: a
        // resposta vinha 502, `json.data` era undefined, nada era gravado — e a
        // tela ficava dizendo "Preparando o código… Isso leva alguns segundos"
        // PARA SEMPRE. Uma mentira gentil é pior que um erro: a pessoa espera
        // por algo que nunca vai acontecer, e a única saída visível é pular.
        setInfo({
          status: "ERROR",
          session: sessionName,
          error: json.error?.message ? t(json.error.message) : `${t("o servidor respondeu")} ${res.status}`,
        });
      } catch (err) {
        if (!cancelled) setInfo({ status: "ERROR", session: sessionName, error: String(err) });
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ligada, sessionName, t, receberSessao]);

  // Lê o estado a cada 3 segundos até conectar ou vencer. Também preso à escolha: sem
  // isto, quem escolheu outra forma seguiria batendo numa sessão que nunca subiu.
  useEffect(() => {
    if (!ligada) return;
    if (status === "WORKING" || status === "FAILED") return;
    const id = setInterval(async () => {
      try {
        const res = await fetch(ROTA);
        const json = (await res.json()) as { data?: SessaoDoWhatsapp };
        if (json.data) {
          receberSessao(json.data);
          if (json.data.status === "SCAN_QR_CODE") setQrTick((n) => n + 1);
        }
        // Falha de leitura durante a espera NÃO é transitória quando se
        // repete: sem isto, a tela seguia em "preparando" enquanto toda
        // tentativa falhava.
        if (!res.ok) {
          setInfo((antes) =>
            antes.status === "INIT" || antes.status === "STARTING"
              ? { status: "ERROR", session: sessionName, error: `o servidor respondeu ${res.status}` }
              : antes,
          );
        }
      } catch {
        setInfo((antes) =>
          antes.status === "INIT" || antes.status === "STARTING"
            ? { status: "ERROR", session: sessionName, error: "não consegui falar com o servidor" }
            : antes,
        );
      }
    }, 3000);
    return () => clearInterval(id);
  }, [ligada, status, sessionName, receberSessao]);

  /**
   * Antes de pedir um código: garante que a sessão ainda dura o que a tela promete, trocando a que já
   * esperou demais. Em 28/12/2026 um cliente em teste pediu três códigos numa sessão velha, e um deles
   * durou um minuto. A tela não muda no meio; se a troca falhar, lança e quem pediu mostra o erro.
   */
  const garantirTempoParaOCodigo = useCallback(async () => {
    if (subiuEm.current !== null && Date.now() - subiuEm.current < AINDA_CABE_UM_CODIGO_MS) return;
    renovando.current = true;
    try {
      const ler = async (init?: RequestInit) => {
        const res = await fetch(init ? `${ROTA}?restart=1` : ROTA, init);
        return ((await res.json()) as { data?: SessaoDoWhatsapp }).data;
      };
      let sessao = await ler({ method: "POST", headers: { "Idempotency-Key": randomId() } });
      for (let i = 0; i < LEITURAS_ATE_SUBIR && sessao?.status === "STARTING"; i += 1) {
        await new Promise((pronto) => setTimeout(pronto, ESPERA_ENTRE_LEITURAS_MS));
        sessao = await ler();
      }
      if (sessao?.status !== "SCAN_QR_CODE" && sessao?.status !== "WORKING") throw new Error("a sessão não subiu");
      subiuEm.current = Date.now();
      renovando.current = false;
      receberSessao(sessao);
    } finally {
      renovando.current = false;
    }
  }, [receberSessao]);

  /** Derruba a sessão morta e sobe outra. A leitura volta sozinha, porque `status` sai de FAILED. */
  async function reiniciar() {
    setBusy(true);
    try {
      const res = await fetch(`${ROTA}?restart=1`, { method: "POST", headers: { "Idempotency-Key": restartKey.current ??= randomId() } });
      const json = (await res.json()) as { data?: SessaoDoWhatsapp };
      if (json.data) {
        receberSessao(json.data);
        subiuEm.current = Date.now();
        restartKey.current = null;
      } else toast.error(t("Não consegui gerar outro código. Tente de novo em alguns segundos."));
    } catch {
      toast.error(t("Não consegui falar com o servidor. Confira sua conexão e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  return { info, status, qrTick, busy, reiniciar, garantirTempoParaOCodigo };
}
