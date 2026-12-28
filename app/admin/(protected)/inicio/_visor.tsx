"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { enderecoDaPrevia, ROTA_DA_PREVIA, TELAS_DA_PREVIA, telaDaPrevia, vizinhaDaPrevia, type TelaDaPrevia } from "@/lib/onboarding/previa-do-inicio";
import { ArrowSquareOut, CaretLeft, CaretRight, DeviceMobile, MonitorPlay } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const APARELHOS = {
  celular: { rotulo: "No celular", largura: 390, altura: 780, Icone: DeviceMobile },
  computador: { rotulo: "No computador", largura: 1280, altura: 800, Icone: MonitorPlay },
} as const;

/**
 * As telas num aparelho desenhado. É um `iframe` porque elas mudam com a largura da JANELA:
 * só assim o celular daqui é o celular do cliente. Tocar nos botões de dentro também avança,
 * e a lista acompanha pelo endereço que o `iframe` carregou.
 */
export function VisorDoInicio() {
  const t = useT();
  const [tela, setTela] = useState<TelaDaPrevia>("entrada");
  const [aparelho, setAparelho] = useState<keyof typeof APARELHOS>("celular");
  const [espaco, setEspaco] = useState(0);
  const palco = useRef<HTMLDivElement>(null);
  const janela = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!palco.current) return;
    const mede = new ResizeObserver(([caixa]) => setEspaco(caixa?.contentRect.width ?? 0));
    mede.observe(palco.current);
    return () => mede.disconnect();
  }, []);

  const ir = (alvo: TelaDaPrevia | null) => {
    if (!alvo) return;
    setTela(alvo);
    janela.current?.contentWindow?.location.replace(enderecoDaPrevia(alvo));
  };

  const { largura, altura } = APARELHOS[aparelho];
  const escala = espaco ? Math.min(1, espaco / largura) : 1;
  const i = TELAS_DA_PREVIA.findIndex((x) => x.id === tela);
  const atual = TELAS_DA_PREVIA[i]!;

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <ol className="hidden space-y-1 lg:block" aria-label={t("Telas do início")}>
        {TELAS_DA_PREVIA.map((x, n) => (
          <li key={x.id}>
            <button
              type="button"
              aria-current={x.id === tela ? "step" : undefined}
              onClick={() => ir(x.id)}
              className={cn(
                "flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted",
                x.id === tela && "bg-muted font-medium",
              )}
            >
              <span className="w-4 shrink-0 text-right text-text-muted tabular-nums">{n + 1}</span>
              {t(x.nome)}
            </button>
          </li>
        ))}
      </ol>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1" role="group" aria-label={t("Onde ver")}>
            {(Object.keys(APARELHOS) as (keyof typeof APARELHOS)[]).map((a) => {
              const { Icone } = APARELHOS[a];
              return (
                <Button key={a} type="button" size="sm" className="max-md:min-h-11" variant={a === aparelho ? "default" : "outline"} aria-pressed={a === aparelho} onClick={() => setAparelho(a)}>
                  <Icone aria-hidden /> {t(APARELHOS[a].rotulo)}
                </Button>
              );
            })}
          </div>
          <Button asChild size="sm" variant="ghost" className="max-md:min-h-11">
            <a href={enderecoDaPrevia(tela)} target="_blank" rel="noreferrer">
              <ArrowSquareOut aria-hidden /> {t("Abrir em tamanho real")}
            </a>
          </Button>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div aria-live="polite">
            <p className="font-medium">
              {i + 1}. {t(atual.nome)}
            </p>
            <p className="max-w-xl text-sm text-text-muted">{t(atual.oQue)}</p>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button type="button" size="icon" variant="outline" className="max-md:size-11" aria-label={t("Anterior")} disabled={i === 0} onClick={() => ir(vizinhaDaPrevia(tela, -1))}>
              <CaretLeft aria-hidden />
            </Button>
            <Button type="button" size="icon" variant="outline" className="max-md:size-11" aria-label={t("Próxima")} disabled={i === TELAS_DA_PREVIA.length - 1} onClick={() => ir(vizinhaDaPrevia(tela, 1))}>
              <CaretRight aria-hidden />
            </Button>
          </div>
        </div>

        <div ref={palco}>
          <div
            className={cn("mx-auto overflow-hidden border bg-background shadow-sm", aparelho === "celular" ? "rounded-[2rem]" : "rounded-xl")}
            style={{ width: largura * escala, height: altura * escala }}
          >
            <iframe
              ref={janela}
              src={enderecoDaPrevia("entrada")}
              title={t("Início do cliente")}
              className="origin-top-left border-0"
              style={{ width: largura, height: altura, transform: `scale(${escala})` }}
              onLoad={() => {
                // Sessão vencida leva ao login, que não se deixa emoldurar: não há endereço a ler.
                try {
                  const { pathname, search } = janela.current!.contentWindow!.location;
                  if (pathname === ROTA_DA_PREVIA) setTela(telaDaPrevia(new URLSearchParams(search).get("tela")));
                } catch {
                  /* fica na tela que a pessoa escolheu */
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
