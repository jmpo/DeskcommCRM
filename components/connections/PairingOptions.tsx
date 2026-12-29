"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePrevia } from "@/components/inicio/previa";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { copyToClipboard } from "@/lib/clipboard";
import { useT } from "@/hooks/i18n/useT";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { guardarCodigo, lerCodigo } from "./codigo-em-uso";

/**
 * Both entry points share the form; the parent keeps polling for WORKING.
 *
 * O exemplo do telefone é do país da organização (`perfil.telefoneExemplo`), não « +55 » em duro.
 * O onboarding, que não tem `AuthProvider`, o entrega por `telefoneExemplo`; Conexões o lê do contexto.
 */
export function PairingOptions({
  sessionId,
  qr,
  telefoneExemplo,
  telefoneInicial = "",
  telefoneDoCadastro = "",
  aoDigitarTelefone,
  modo,
  lembrarCodigo = false,
  antesDePedir,
}: {
  sessionId: string;
  qr: ReactNode;
  telefoneExemplo?: string;
  /** O telefone já digitado na tentativa anterior: o código vence e a pessoa não o reescreve. */
  telefoneInicial?: string;
  /** O WhatsApp que a pessoa já deu no formulário do site: vem escrito, e ela troca se atende por outro. */
  telefoneDoCadastro?: string;
  aoDigitarTelefone?: (telefone: string) => void;
  /** A pessoa já escolheu na tela anterior: mostra só esse caminho, sem os dois botões. */
  modo?: "qr" | "code";
  /** Reabre com o código que a pessoa saiu para digitar. Só para quem usa `useSessaoDoWhatsapp`, que o descarta quando a sessão muda. */
  lembrarCodigo?: boolean;
  /** Roda antes de cada pedido (`garantirTempoParaOCodigo`): o código não pode nascer numa sessão que está para cair. */
  antesDePedir?: () => Promise<void>;
}) {
  const t = useT();
  const previa = usePrevia();
  const exemploDoPais = useTelefoneExemplo();
  const id = useId();
  const [mode, setMode] = useState<"qr" | "code">(modo ?? (telefoneInicial ? "code" : "qr"));
  const [noCelular, setNoCelular] = useState(false);
  const [phone, setPhone] = useState(telefoneInicial || telefoneDoCadastro);
  const [code, setCode] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  // Quem abre a tela no próprio celular não tem como escanear a própria tela: ali o
  // código é o único caminho, e o QR na frente era um beco. Num efeito porque só o
  // navegador sabe disso, e a hidratação divergiria.
  useEffect(() => {
    if (modo || typeof window.matchMedia !== "function") return;
    if (!window.matchMedia("(pointer: coarse) and (max-width: 767px)").matches) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNoCelular(true);
    setMode("code");
  }, [modo]);
  // Voltou do WhatsApp: o código que ela saiu para digitar continua na tela.
  useEffect(() => {
    const emUso = lembrarCodigo ? lerCodigo(sessionId) : null;
    if (!emUso) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode("code");
    setPhone(emUso.telefone);
    setCode(emUso.code);
  }, [lembrarCodigo, sessionId]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function requestCode() {
    if (busy || cooldown > 0) return;
    const current = ++generation.current;
    setBusy(true);
    setError(null);
    setCode(null);
    setCopiado(false);
    // O número que veio escrito também é "o já digitado": o código vence e ela volta ao mesmo lugar.
    aoDigitarTelefone?.(phone);
    try {
      if (!previa) await antesDePedir?.();
      if (generation.current !== current) return;
      const result = previa
        ? { data: { code: "ABCD-1234" } }
        : await apiClient.post<{ data: { code: string } }>(
            `/api/v1/channel-sessions/${sessionId}/pairing-code`,
            { phone_number: phone },
            { timeoutMs: 45_000 },
          );
      if (generation.current !== current) return;
      setCode(result.data.code);
      if (lembrarCodigo) guardarCodigo({ sessionId, code: result.data.code, telefone: phone, em: Date.now() });
      setCooldown(30);
    } catch (err) {
      if (generation.current !== current) return;
      setError(
        err instanceof ApiError
          ? err.message
          : t("Não foi possível gerar o código. Tente novamente."),
      );
      setCooldown(30);
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  return (
    <div className="mt-3 w-full space-y-4">
      <div className="flex justify-center gap-2" role="group" aria-label={t("Forma de conectar")} hidden={modo !== undefined}>
        <Button
          type="button"
          variant={mode === "qr" ? "default" : "outline"}
          aria-pressed={mode === "qr"}
          disabled={busy}
          onClick={() => {
            setMode("qr");
            setCode(null);
            setError(null);
          }}
        >
          {t("QR Code")}
        </Button>
        <Button
          type="button"
          variant={mode === "code" ? "default" : "outline"}
          aria-pressed={mode === "code"}
          disabled={busy}
          onClick={() => setMode("code")}
        >
          {t("Conectar por código")}
        </Button>
      </div>
      {mode === "qr" ? (
        <div className="flex justify-center">{qr}</div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void requestCode();
          }}
        >
          {noCelular && (
            <p className="text-sm text-muted-foreground">
              {t("Você está no celular, então o caminho é o código: não dá para escanear a própria tela.")}
            </p>
          )}
          <label htmlFor={id} className="block text-sm font-medium">
            {t("Telefone com código do país e DDD")}
          </label>
          <Input
            id={id}
            type="tel"
            autoComplete="tel"
            placeholder={telefoneExemplo ?? exemploDoPais}
            required
            maxLength={32}
            value={phone}
            disabled={busy}
            onChange={(event) => {
              setPhone(event.target.value);
              aoDigitarTelefone?.(event.target.value);
              setCode(null);
              setError(null);
            }}
          />
          {telefoneDoCadastro && phone === telefoneDoCadastro && (
            <p className="text-xs text-muted-foreground">
              {t("É o número do seu cadastro. Se você atende por outro, troque aqui.")}
            </p>
          )}
          <Button
            type="submit"
            disabled={busy || cooldown > 0 || phone.replace(/\D/g, "").length < 8}
          >
            {busy
              ? t("Gerando código…")
              : cooldown > 0
                ? t("Aguarde {n} s").replace("{n}", String(cooldown))
                : code
                  ? t("Gerar outro código")
                  : t("Gerar código")}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-error-fg">
              {error}
            </p>
          )}
          {code && (
            <div role="status" className="space-y-2 rounded-md border bg-muted/40 p-4 text-center">
              <p
                className="font-mono text-2xl font-semibold tracking-widest"
                aria-label={t("Código de pareamento")}
              >
                {code}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void copyToClipboard(code).then(setCopiado);
                }}
              >
                {copiado ? t("Copiado.") : t("Copiar código")}
              </Button>
              <p className="text-sm">
                {t("Vale dois minutos: copie e vá direto para o WhatsApp, com os passos aqui embaixo.")}
              </p>
              <p className="text-sm">{t("Use este mesmo código: se você pedir outro, este deixa de valer.")}</p>
              <p className="text-xs text-muted-foreground">
                {t("Aguardando a confirmação no celular. Se o código expirar, gere outro.")}
              </p>
            </div>
          )}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("Escreva aqui o número deste WhatsApp e toque em «Gerar código».")}</li>
            <li>
              {t(
                "Copie o código e abra o WhatsApp › Aparelhos conectados › Conectar um aparelho. No Android fica nos três pontinhos; no iPhone, em Configurações.",
              )}
            </li>
            <li>{t("Não escaneie nada: embaixo, toque em «Conectar com número de telefone» e digite o código.")}</li>
          </ol>
          <p className="text-xs text-muted-foreground">
            {t("Se essa opção não aparecer no celular, use o QR Code.")}
          </p>
        </form>
      )}
    </div>
  );
}

/**
 * O código venceu na tela de quem ainda não conectou. É o caso comum (o WhatsApp dá
 * menos de 3 minutos), não uma falha: diz isso e oferece outro. O onboarding e
 * Conexões mostram o mesmo, porque a pessoa pode estar em qualquer um dos dois.
 */
export function CodigoVencido({ gerando, aoGerar }: { gerando: boolean; aoGerar: () => void }) {
  const t = useT();
  return (
    <div className="space-y-2" data-testid="codigo-vencido">
      <p className="text-sm">
        {t("O código expirou antes de alguém escanear. É normal — ele vale só alguns minutos.")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("Deixe o WhatsApp já aberto em")} <strong>{t("Aparelhos conectados")}</strong>{" "}
        {t("antes de gerar o próximo, que aí dá tempo de sobra.")}
      </p>
      <Button type="button" size="sm" className="max-md:min-h-11" disabled={gerando} onClick={aoGerar}>
        {gerando ? t("Gerando…") : t("Gerar outro código")}
      </Button>
    </div>
  );
}
