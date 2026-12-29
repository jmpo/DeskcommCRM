"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { registrarNumeroDaGuia } from "@/app/actions/onboarding/registrarNumeroDaGuia";
import { lerCodigo } from "@/components/connections/codigo-em-uso";
import { CodigoVencido, PairingOptions } from "@/components/connections/PairingOptions";
import { useSessaoDoWhatsapp, type SessaoDoWhatsapp } from "@/components/connections/useSessaoDoWhatsapp";
import { useUmClique } from "@/components/connections/useUmClique";
import { Mascote } from "@/components/inicio/Mascote";
import { SetaDeVolta } from "@/components/inicio/Pecas";
import { QR_DE_EXEMPLO, usePrevia } from "@/components/inicio/previa";
import { Realce } from "@/components/inicio/Realce";
import { useT } from "@/hooks/i18n/useT";
import { ROTA_DA_GUIA } from "@/lib/onboarding/rotas-da-guia";

type Forma = "codigo" | "qr" | "oficial";

const FORMAS: Record<Forma, { titulo: string; quando: string; como: string; botao: string }> = {
  codigo: {
    titulo: "Com um código",
    quando: "Se o seu WhatsApp está neste celular",
    como: "Damos um código e você o digita no WhatsApp, em Aparelhos conectados.",
    botao: "Pedir meu código",
  },
  qr: {
    titulo: "Com um QR",
    quando: "Se você abre o sistema em outra tela",
    como: "Abra o sistema no computador e escaneie o QR com o celular do seu negócio.",
    botao: "Ver o QR",
  },
  oficial: {
    titulo: "WhatsApp oficial",
    quando: "Entrando com o seu Facebook",
    como: "Abre a janela do Facebook, você escolhe o seu negócio e confirma o seu número. Tenha à mão o app WhatsApp Business.",
    botao: "Continuar com o Facebook",
  },
};

export function ConectarWhatsapp({
  sessionName,
  peloCelular,
  oficial,
  qrDireto,
  concluindoOficial,
  telefoneExemplo,
  telefoneDoCadastro,
}: {
  sessionName: string;
  peloCelular: boolean;
  oficial: boolean;
  /** Veio do botão «Escanear o QR» da guia: não pergunta de novo. */
  qrDireto: boolean;
  /** Volta da Meta: a conexão se conclui aqui. */
  concluindoOficial: boolean;
  telefoneExemplo: string;
  telefoneDoCadastro?: string;
}) {
  const t = useT();
  const previa = usePrevia();
  const router = useRouter();
  const formas = [...(peloCelular ? (["codigo", "qr"] as const) : []), ...(oficial ? (["oficial"] as const) : [])];
  const [forma, setForma] = useState<Forma>(qrDireto ? "qr" : concluindoOficial ? "oficial" : (formas[0] ?? "oficial"));
  const [comecou, setComecou] = useState(qrDireto);
  const [numeroNovo, setNumeroNovo] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  // Voltou do WhatsApp com um código ainda valendo: vai direto para ele. Num efeito porque
  // só o navegador sabe disso, e a hidratação divergiria.
  useEffect(() => {
    if (previa || qrDireto || concluindoOficial || !lerCodigo()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForma("codigo");
    setComecou(true);
  }, [previa, qrDireto, concluindoOficial]);

  const pronto = () => {
    toast.success(t("WhatsApp conectado."));
    router.replace(ROTA_DA_GUIA);
    router.refresh();
  };
  const { abrindo, concluindo, abrir } = useUmClique({ aoConcluir: pronto, aoFalhar: setFalha });

  if (concluindo) return <Espera texto={t("Estamos terminando de conectar o seu WhatsApp…")} />;

  if (comecou && forma !== "oficial") {
    return (
      <PeloCelular
        modo={forma === "qr" ? "qr" : "code"}
        sessionName={sessionName}
        telefoneExemplo={telefoneExemplo}
        telefoneDoCadastro={telefoneDoCadastro}
        aoConectar={pronto}
        aoVoltar={() => setComecou(false)}
      />
    );
  }

  const escolhida = FORMAS[forma];
  return (
    <div className="ini-conectar-coluna">
      <Link href={ROTA_DA_GUIA} className="ini-voltar">
        <SetaDeVolta />
        {t("Primeiros passos")}
      </Link>
      <div className="ini-grupo">
        <h1 className="ini-titulo">
          <Realce texto={t("Como você prefere [conectar]?")} />
        </h1>
        <p className="ini-texto">{t("Escolha a que for mais cômoda para você.")}</p>
      </div>
      <div className="ini-formas" role="radiogroup" aria-label={t("Forma de conectar")}>
        {formas.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={f === forma} className="ini-forma" onClick={() => setForma(f)}>
            <span>
              <strong>{t(FORMAS[f].titulo)}</strong>
              <small>{t(FORMAS[f].quando)}</small>
            </span>
            <span className="ini-ponto" aria-hidden />
          </button>
        ))}
      </div>
      <p className="ini-explica" aria-live="polite">
        {t(escolhida.como)}
      </p>
      {forma === "oficial" && (
        <label className="ini-marcar">
          <input type="checkbox" checked={numeroNovo} onChange={(e) => setNumeroNovo(e.target.checked)} />
          {t("É um número novo, que ainda não uso no WhatsApp")}
        </label>
      )}
      {falha && (
        <p role="alert" className="ini-erro">
          {falha}
        </p>
      )}
      <button
        type="button"
        className="ini-botao"
        disabled={abrindo}
        onClick={() => {
          setFalha(null);
          if (forma === "oficial" && previa) previa.avancar();
          else if (forma === "oficial") void abrir({ coexistencia: !numeroNovo });
          else setComecou(true);
        }}
      >
        {abrindo ? t("Abrindo…") : t(escolhida.botao)}
      </button>
    </div>
  );
}

function Espera({ texto }: { texto: string }) {
  return (
    <div className="ini-conectar-coluna ini-espera" role="status">
      <Mascote pose="espia" />
      <p className="ini-texto">{texto}</p>
    </div>
  );
}

/** O QR ou o código. Montar é a escolha da pessoa: é aqui, e só aqui, que a sessão sobe. */
function PeloCelular({
  modo,
  sessionName,
  telefoneExemplo,
  telefoneDoCadastro,
  aoConectar,
  aoVoltar,
}: {
  modo: "qr" | "code";
  sessionName: string;
  telefoneExemplo: string;
  telefoneDoCadastro?: string;
  aoConectar: () => void;
  aoVoltar: () => void;
}) {
  const t = useT();
  const previa = usePrevia();
  const { info: lida, qrTick, busy, reiniciar, garantirTempoParaOCodigo } = useSessaoDoWhatsapp({ ligada: !previa, sessionName });
  const info: SessaoDoWhatsapp = previa ? { status: "SCAN_QR_CODE", session: sessionName, channel_session_id: "previa" } : lida;
  const status = info.status;
  const [telefone, setTelefone] = useState("");
  const [qrFalhou, setQrFalhou] = useState(false);
  const avisou = useRef(false);

  useEffect(() => {
    if (status !== "WORKING" || avisou.current) return;
    avisou.current = true;
    // O número já está no ar: se só o registro falhar, a guia mesmo assim o encontra no banco.
    void registrarNumeroDaGuia(sessionName).catch(() => undefined).finally(aoConectar);
  }, [status, sessionName, aoConectar]);

  const preparando = status === "INIT" || status === "STARTING" || (status === "SCAN_QR_CODE" && !info.channel_session_id);
  return (
    <div className="ini-conectar-coluna">
      <button type="button" className="ini-voltar" onClick={aoVoltar}>
        <SetaDeVolta />
        {t("Outras formas")}
      </button>
      <h1 className="ini-titulo">
        <Realce texto={modo === "qr" ? t("Escaneie o [QR]") : t("Peça o seu [código]")} />
      </h1>
      <div className="ini-caixa" data-testid="conexao-pelo-celular" data-status={status}>
        {status === "WORKING" ? (
          <p className="ini-texto" role="status">
            {t("WhatsApp conectado.")}
          </p>
        ) : preparando ? (
          <p className="ini-digitando" role="status">
            <i aria-hidden>
              <b />
            </i>
            {t("Preparando a conexão. Leva alguns segundos.")}
          </p>
        ) : status === "SCAN_QR_CODE" && info.channel_session_id ? (
          <>
            {modo === "qr" && (
              <p className="ini-texto">
                {t("No celular do seu negócio, abra o WhatsApp › Aparelhos conectados › Conectar um aparelho e aponte para este QR.")}
              </p>
            )}
            <PairingOptions
              key={info.channel_session_id}
              modo={modo}
              lembrarCodigo={!previa}
              antesDePedir={garantirTempoParaOCodigo}
              sessionId={info.channel_session_id}
              telefoneExemplo={telefoneExemplo}
              telefoneInicial={telefone}
              telefoneDoCadastro={telefoneDoCadastro}
              aoDigitarTelefone={setTelefone}
              qr={
                qrFalhou ? (
                  <button
                    type="button"
                    className="ini-botao ini-botao-medio ini-botao-claro"
                    onClick={() => {
                      setQrFalhou(false);
                      void reiniciar();
                    }}
                  >
                    {t("O QR não apareceu. Tentar de novo")}
                  </button>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- PNG do próprio servidor, muda a cada leitura
                  <img
                    key={qrTick}
                    src={previa ? QR_DE_EXEMPLO : `/api/v1/onboarding/whatsapp/qr?t=${qrTick}`}
                    alt={t("Código QR para conectar o WhatsApp")}
                    width={264}
                    height={264}
                    className="ini-qr"
                    onError={() => setQrFalhou(true)}
                  />
                )
              }
            />
          </>
        ) : status === "FAILED" ? (
          <CodigoVencido gerando={busy} aoGerar={() => void reiniciar()} />
        ) : (
          <>
            <p className="ini-texto" role="alert">
              {t("O WhatsApp não respondeu agora. Tente de novo em alguns segundos ou use outra forma.")}
            </p>
            <button type="button" className="ini-botao ini-botao-medio" disabled={busy} onClick={() => void reiniciar()}>
              {busy ? t("Tentando…") : t("Tentar de novo")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
